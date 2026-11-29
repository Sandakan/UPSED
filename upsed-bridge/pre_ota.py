Import("env")
import base64
import json
import os
import socket
import struct
import sys
import time
from pathlib import Path

# Resolve UPSED_OTA_SECRET from system environment or root .env file
secret = os.environ.get("UPSED_OTA_SECRET")
if not secret:
    root_env = Path(env.get("PROJECT_DIR")).parent / ".env"
    if root_env.exists():
        try:
            with open(root_env, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line.startswith("UPSED_OTA_SECRET="):
                        secret = line.split("=", 1)[1].strip("'\" \t\r\n")
                        break
        except Exception:
            pass

if not secret:
    secret = "upsed-ota-default-secret"

# 1. Inject into C++ compiler preprocessor definitions for all builds
# SCons uses '$' for variable substitution; escape '$' as '$$' to prevent variable expansion
scons_escaped_secret = secret.replace("$", "$$")
env.Append(CPPDEFINES=[("BRIDGE_OTA_SECRET", f'\\"{scons_escaped_secret}\\"')])

# 2. Inject into UPLOAD_FLAGS and register custom uploader ONLY for espota protocol
if env.get("UPLOAD_PROTOCOL") == "espota":
    current_flags = env.get("UPLOAD_FLAGS", [])
    if isinstance(current_flags, str):
        current_flags = current_flags.split()
    elif isinstance(current_flags, tuple):
        current_flags = list(current_flags)

    new_flags = [f for f in current_flags if not f.startswith("--auth")]
    new_flags.append(f"--auth={scons_escaped_secret}")
    env.Replace(UPLOAD_FLAGS=new_flags)

    def _ws_connect(host, port=81, timeout=4.0):
        sock = socket.create_connection((host, port), timeout=timeout)
        sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET / HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(1024)
            if not chunk:
                sock.close()
                raise RuntimeError("WebSocket handshake closed unexpectedly")
            buf += chunk
        if b"101" not in buf.split(b"\r\n", 1)[0]:
            sock.close()
            raise RuntimeError("WebSocket handshake rejected")
        return sock

    def _ws_send_text(sock, text):
        data = text.encode("utf-8")
        mask = os.urandom(4)
        length = len(data)
        header = bytearray([0x81])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
        sock.sendall(bytes(header) + masked)

    def _recv_exact(sock, n):
        buf = bytearray()
        while len(buf) < n:
            chunk = sock.recv(n - len(buf))
            if not chunk:
                raise RuntimeError("WebSocket connection closed")
            buf.extend(chunk)
        return bytes(buf)

    def _ws_recv_text(sock):
        while True:
            b0, b1 = _recv_exact(sock, 2)
            opcode = b0 & 0x0F
            masked = (b1 & 0x80) != 0
            length = b1 & 0x7F
            if length == 126:
                length = struct.unpack("!H", _recv_exact(sock, 2))[0]
            elif length == 127:
                length = struct.unpack("!Q", _recv_exact(sock, 8))[0]
            mask = _recv_exact(sock, 4) if masked else None
            payload = _recv_exact(sock, length)
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 0x1:
                return payload.decode("utf-8", errors="replace")
            if opcode == 0x8:
                raise RuntimeError("WebSocket closed by bridge")
            if opcode == 0x9:
                # Respond to ping with pong
                sock.sendall(bytes([0x8A, 0x80]) + os.urandom(4))

    def _ws_rpc(sock, req_id, method, params=None):
        _ws_send_text(
            sock,
            json.dumps({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}),
        )
        while True:
            msg = json.loads(_ws_recv_text(sock))
            if msg.get("id") == req_id:
                return msg.get("result") or {}

    def _ensure_physical_ota_approval(host):
        try:
            sock = _ws_connect(host, 81, timeout=4.0)
        except Exception as exc:
            print(f"[OTA] Could not reach bridge WebSocket ({host}:81): {exc}. Trying espota directly...")
            return True

        try:
            res = _ws_rpc(sock, 1, "bridge.pollOtaApproval")
            if res.get("approved"):
                print("[OTA] ESP32 Bridge is already in approved OTA flash mode.")
                return True

            start_res = _ws_rpc(sock, 2, "bridge.startOta")
            if start_res.get("ota_ready"):
                return True

            timeout_sec = int(start_res.get("approval_timeout_sec") or 30)
            print(
                f"\n[OTA] OTA flash mode is locked. Press or hold the physical BOOT button "
                f"on your ESP32-S3 Bridge within {timeout_sec}s to authorize OTA flashing..."
            )
            deadline = time.monotonic() + timeout_sec + 2
            req_id = 3
            last_rem = None
            while time.monotonic() < deadline:
                time.sleep(0.5)
                poll = _ws_rpc(sock, req_id, "bridge.pollOtaApproval")
                req_id += 1
                if poll.get("approved"):
                    print("[OTA] Physical BOOT button approved! Starting wireless flash...")
                    return True
                if poll.get("expired"):
                    print("\n[OTA] Timed out waiting for physical BOOT button press (30s grace period expired).")
                    return False
                rem = poll.get("remaining_sec")
                if rem is not None and rem != last_rem and rem % 5 == 0:
                    print(f"[OTA] Waiting for BOOT button press... ({rem}s remaining)")
                    last_rem = rem

            print("\n[OTA] Timed out waiting for physical BOOT button press.")
            return False
        except Exception as exc:
            print(f"[OTA] WebSocket approval check failed ({exc}); aborting.")
            return False
        finally:
            try:
                sock.close()
            except Exception:
                pass

    # 3. Smart OTA Upload Wrapper with Physical BOOT Approval & Factory Fallback
    def custom_ota_upload(target, source, env):
        import subprocess
        uploader = env.subst("$UPLOADER")
        python_exe = sys.executable or env.subst("$PYTHONEXE")
        source_file = str(source[0])
        upload_port = env.subst("$UPLOAD_PORT") or "upsed-bridge.local"

        if not _ensure_physical_ota_approval(upload_port):
            return 1

        cmd_base = [python_exe, uploader, "-i", upload_port, "-p", "3232", "-f", source_file]

        # Attempt 1: Configured secret from .env
        print(f"\n[OTA] Attempting upload to {upload_port} with configured secret ({secret[:4]}***)...")
        res = subprocess.run(cmd_base + ["-a", secret])
        if res.returncode == 0:
            return 0

        # Attempt 2: Fallback to default factory secret if configured secret failed and differs
        if secret != "upsed-ota-default-secret":
            print("\n[OTA] Configured secret authentication failed. Retrying with default factory secret...")
            res2 = subprocess.run(cmd_base + ["-a", "upsed-ota-default-secret"])
            if res2.returncode == 0:
                print("[OTA] Successfully flashed firmware using factory fallback! Device will now boot with your configured secret.")
                return 0

        return res.returncode

    env.Replace(UPLOADCMD=custom_ota_upload)
