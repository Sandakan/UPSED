#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <mbedtls/version.h>
#if defined(MBEDTLS_VERSION_MAJOR) && MBEDTLS_VERSION_MAJOR >= 4
#include <psa/crypto.h>
#else
#include <mbedtls/md.h>
#endif
#include <math.h>
#include <time.h>

#include "q1_parser.h"
#include "diag_log.h"

// ============================================================================
// UPSED Hardware Bridge — TuyaLink MQTT over TLS Controller (Port 8883)
// ============================================================================

enum TuyaConnState {
    TUYA_STATE_DISABLED,
    TUYA_STATE_WAITING_NTP,
    TUYA_STATE_CONNECTING,
    TUYA_STATE_CONNECTED,
    TUYA_STATE_RETRY_BACKOFF,
    TUYA_STATE_AUTH_FAILED
};

struct TuyaReportPolicy {
    unsigned long utilityCooldownMs;
    unsigned long batteryCooldownMs;
    int battPctDelta;
    int loadPctDelta;
    float voltageDelta;
    float battVoltageDelta;
    float tempDelta;

    static TuyaReportPolicy forProfile(const String& profile) {
        if (profile == "live") {
            return { 15000UL, 10000UL, 1, 2, 2.0f, 0.10f, 0.5f };
        }
        if (profile == "balanced") {
            return { 30000UL, 15000UL, 1, 3, 3.0f, 0.20f, 1.0f };
        }
        // Default: "eco" (Free Tier Quota Saver)
        return { 60000UL, 20000UL, 2, 5, 5.0f, 0.30f, 2.0f };
    }
};

typedef String (*UpsCommandExecutorFn)(const String& rawCmd, bool isStandalonePoll);
typedef void (*TuyaStateCallbackFn)(TuyaConnState state, const char* reason);
typedef void (*TuyaPublishCallbackFn)();

class TuyaMqttController {
public:
    TuyaMqttController() : mqttClient(tlsClient) {}

    void begin(DiagLogger* logger, UpsCommandExecutorFn cmdExec) {
        log = logger;
        execCmd = cmdExec;

        loadConfig();
        tlsClient.setInsecure();
        tlsClient.setTimeout(10); // 10s socket timeout for TLS handshakes
        mqttClient.setBufferSize(2048);
        mqttClient.setKeepAlive(60);
        mqttClient.setSocketTimeout(8); // 8s timeout for MQTT operations
        mqttClient.setCallback([this](char* topic, byte* payload, unsigned int length) {
            this->onMqttMessage(topic, payload, length);
        });

        if (!enabled) {
            transitionState(TUYA_STATE_DISABLED, "disabled_on_boot");
        }
    }

    void setStateCallback(TuyaStateCallbackFn cb) { stateCb = cb; }
    void setPublishCallback(TuyaPublishCallbackFn cb) { publishCb = cb; }

    void loadConfig() {
        Preferences p;
        p.begin("upsed-tuya", true);
        enabled = p.getBool("enabled", false);
        region = p.getString("region", "eu");
        productId = p.getString("prod_id", "");
        deviceId = p.getString("dev_id", "");
        deviceSecret = p.getString("secret", "");
        offMode = p.getString("off_mode", "SOFF");
        interlockPct = p.getInt("interlock", 8);
        reportProfile = normalizeReportProfile(p.getString("rep_prof", "eco"));
        heartbeatSec = constrain(p.getUInt("hb_sec", 900U), 30U, 3600U);
        p.end();

        if (interlockPct < 1) interlockPct = 1;
        if (interlockPct > 50) interlockPct = 50;
        if (offMode != "SOFF" && offMode != "S.2") offMode = "SOFF";
    }

    void saveConfig(bool en, const String& reg, const String& prodId, const String& devId,
                    const String& secret, const String& offMd, int interlock,
                    const String& repProfile = "eco", uint32_t hbSec = 900U) {
        enabled = en;
        region = reg.length() > 0 ? reg : "eu";
        productId = prodId;
        deviceId = devId;
        // Preserve existing secret if user passes masked placeholder or empty string when already configured
        if (secret.length() > 0 && secret != "********") {
            deviceSecret = secret;
        }
        offMode = (offMd == "S.2") ? "S.2" : "SOFF";
        interlockPct = constrain(interlock, 1, 50);
        reportProfile = normalizeReportProfile(repProfile);
        heartbeatSec = constrain(hbSec, 30U, 3600U);

        Preferences p;
        p.begin("upsed-tuya", false);
        p.putBool("enabled", enabled);
        p.putString("region", region);
        p.putString("prod_id", productId);
        p.putString("dev_id", deviceId);
        p.putString("secret", deviceSecret);
        p.putString("off_mode", offMode);
        p.putInt("interlock", interlockPct);
        p.putString("rep_prof", reportProfile);
        p.putUInt("hb_sec", heartbeatSec);
        p.end();

        if (mqttClient.connected()) {
            mqttClient.disconnect();
        }
        tlsClient.stop();
        retryCount = 0;
        nextRetryMs = 0;
        lastError = enabled ? "Reconnecting with updated config..." : "Disabled";

        if (log) {
            log->info("[TUYA] Configuration saved (Enabled: %s, Region: %s, DeviceID: %s, OffMode: %s, Interlock: %d%%, Profile: %s, Heartbeat: %us)",
                      enabled ? "true" : "false", region.c_str(), deviceId.c_str(), offMode.c_str(), interlockPct,
                      reportProfile.c_str(), heartbeatSec);
        }

        if (!enabled) {
            transitionState(TUYA_STATE_DISABLED, "disabled_by_user");
        } else {
            transitionState(TUYA_STATE_CONNECTING, "config_updated");
        }
    }

    void forceReconnect() {
        retryCount = 0;
        nextRetryMs = 0;
        if (mqttClient.connected()) {
            mqttClient.disconnect();
        }
        tlsClient.stop();
        lastError = "Forcing immediate reconnect...";
        if (log) log->info("[TUYA] Manual reconnect requested via RPC");

        if (!enabled) {
            transitionState(TUYA_STATE_DISABLED, "disabled");
            return;
        }
        transitionState(TUYA_STATE_CONNECTING, "manual_reconnect");
    }

    const char* getBrokerHost() const {
        if (region == "us") return "m1.tuyaus.com";
        if (region == "cn") return "m1.tuyacn.com";
        if (region == "in") return "m1.tuyain.com";
        return "m1.tuyaeu.com";
    }

    bool isEnabled() const { return enabled; }
    bool isConnected() { return enabled && mqttClient.connected(); }
    const String& getRegion() const { return region; }
    const String& getLastError() const { return lastError; }
    const String& getReportProfile() const { return reportProfile; }
    uint32_t getHeartbeatSec() const { return heartbeatSec; }

    uint32_t getMessagesToday() const {
        time_t now = time(nullptr);
        if (now > 1700000000) {
            uint32_t today = static_cast<uint32_t>(now / 86400UL);
            if (lastPublishEpochDay != 0 && today != lastPublishEpochDay) {
                return 0;
            }
        }
        return messagesToday;
    }

    TuyaConnState getConnState() const { return connState; }
    const char* getConnStateStr() const {
        switch (connState) {
            case TUYA_STATE_DISABLED: return "disabled";
            case TUYA_STATE_WAITING_NTP: return "waiting_ntp";
            case TUYA_STATE_CONNECTING: return "connecting";
            case TUYA_STATE_CONNECTED: return "connected";
            case TUYA_STATE_RETRY_BACKOFF: return "retrying";
            case TUYA_STATE_AUTH_FAILED: return "auth_failed";
            default: return "unknown";
        }
    }

    uint32_t getRetryCount() const { return retryCount; }
    uint32_t getNextRetrySec() const {
        unsigned long now = millis();
        if (nextRetryMs > now) {
            return static_cast<uint32_t>((nextRetryMs - now) / 1000UL);
        }
        return 0;
    }

    void populateConfigJson(JsonObject& obj, const UpsTelemetrySnapshot& snap, bool isProxyMode) {
        obj["enabled"] = enabled;
        obj["region"] = region;
        obj["broker"] = getBrokerHost();
        obj["product_id"] = productId;
        obj["device_id"] = deviceId;
        obj["has_secret"] = (deviceSecret.length() > 0);
        obj["off_mode"] = offMode;
        obj["interlock_pct"] = interlockPct;
        obj["connected"] = isConnected();
        obj["state"] = getConnStateStr();
        obj["retry_count"] = retryCount;
        obj["next_retry_sec"] = getNextRetrySec();
        obj["last_error"] = lastError;
        obj["output_enabled"] = snap.outputEnabled;
        obj["pc_online"] = isPcOnline(snap, isProxyMode);
        obj["report_profile"] = reportProfile;
        obj["heartbeat_sec"] = heartbeatSec;
        obj["messages_today"] = getMessagesToday();
        obj["messages_session"] = messagesSession;
        obj["last_publish_reason"] = lastPublishReason;
        obj["last_publish_age_sec"] = (lastReportMs > 0)
            ? static_cast<uint32_t>((millis() - lastReportMs) / 1000UL)
            : 0U;
    }

    bool isPcOnline(const UpsTelemetrySnapshot& snap, bool isProxyMode) const {
        return isProxyMode || (snap.valid && snap.loadPct > interlockPct);
    }

    void loop(const UpsTelemetrySnapshot& snap, bool isProxyMode, bool isOtaActive) {
        pausedFlag = isOtaActive;
        if (!enabled || isOtaActive || WiFi.status() != WL_CONNECTED) {
            if (mqttClient.connected() && (!enabled || isOtaActive)) {
                mqttClient.disconnect();
                tlsClient.stop();
            }
            if (!enabled && connState != TUYA_STATE_DISABLED) {
                transitionState(TUYA_STATE_DISABLED, "disabled");
            }
            return;
        }

        if (productId.length() == 0 || deviceId.length() == 0 || deviceSecret.length() == 0) {
            lastError = "Missing ProductID, DeviceID, or DeviceSecret";
            if (connState != TUYA_STATE_AUTH_FAILED) {
                transitionState(TUYA_STATE_AUTH_FAILED, "missing_credentials");
            }
            return;
        }

        unsigned long nowMs = millis();

        if (!mqttClient.connected()) {
            // If we previously thought we were connected, notice the drop
            if (connState == TUYA_STATE_CONNECTED) {
                tlsClient.stop();
                lastError = "Tuya MQTT connection dropped";
                if (log) log->warn("[TUYA] Connection lost. Entering retry backoff...");
                retryCount++;
                unsigned long backoff = calculateBackoffMs(false);
                nextRetryMs = nowMs + backoff;
                transitionState(TUYA_STATE_RETRY_BACKOFF, "connection_dropped");
                return;
            }

            // Check system clock synchronization (non-blocking)
            time_t now = time(nullptr);
            if (now < 1700000000) {
                if (connState != TUYA_STATE_WAITING_NTP) {
                    transitionState(TUYA_STATE_WAITING_NTP, "waiting_for_clock");
                    if (log) log->info("[TUYA] Waiting for system clock synchronization (NTP)...");
                }
                lastError = "Waiting for NTP clock sync...";
                return;
            }

            // Check if backoff interval has elapsed
            if (nowMs < nextRetryMs) {
                return;
            }

            attemptConnect();
            return;
        }

        mqttClient.loop();

        if (!snap.valid) {
            return;
        }

        const char* publishReason = nullptr;
        bool currPcOnline = isPcOnline(snap, isProxyMode);

        // 1. Initial baseline or critical state edge (immediate publish)
        if (!hasPublishedBaseline) {
            publishReason = "initial";
        } else if (snap.utilityFail != prevUtilityFail ||
                   snap.batteryLow != prevBatteryLow ||
                   snap.outputEnabled != prevOutputEnabled ||
                   currPcOnline != prevPcOnline ||
                   snap.upsFailed != prevUpsFailed ||
                   snap.avrActive != prevAvrActive ||
                   snap.beeperOn != prevBeeperOn ||
                   snap.testInProgress != prevTestInProgress ||
                   snap.outlet1On != prevOutlet1On ||
                   snap.outlet2On != prevOutlet2On) {
            publishReason = "edge";
        }

        // 2. Periodic heartbeat (keeps cloud state fresh when UPS is steady)
        unsigned long heartbeatMs = static_cast<unsigned long>(heartbeatSec) * 1000UL;
        if (publishReason == nullptr && (nowMs - lastReportMs >= heartbeatMs)) {
            publishReason = "heartbeat";
        }

        // 3. Analog deadband with cooldown (faster updates while on battery)
        if (publishReason == nullptr) {
            TuyaReportPolicy policy = TuyaReportPolicy::forProfile(reportProfile);
            unsigned long cooldownMs = snap.utilityFail ? policy.batteryCooldownMs : policy.utilityCooldownMs;
            if (nowMs - lastReportMs >= cooldownMs) {
                if (abs(snap.batteryPct - prevBatteryPct) >= policy.battPctDelta ||
                    abs(snap.loadPct - prevLoadPct) >= policy.loadPctDelta ||
                    fabsf(snap.gridVoltage - prevGridVoltage) >= policy.voltageDelta ||
                    fabsf(snap.outputVoltage - prevOutputVoltage) >= policy.voltageDelta ||
                    fabsf(snap.batteryVoltage - prevBatteryVoltage) >= policy.battVoltageDelta ||
                    fabsf(snap.temperatureC - prevTemperatureC) >= policy.tempDelta) {
                    publishReason = "deadband";
                }
            }
        }

        if (publishReason != nullptr) {
            publishTelemetryReport(snap, isProxyMode, publishReason);
        }
    }

    bool publishTelemetryReport(const UpsTelemetrySnapshot& snap, bool isProxyMode, const char* reason = "manual") {
        if (!mqttClient.connected()) {
            lastError = "MQTT not connected";
            return false;
        }

        bool currPcOnline = isPcOnline(snap, isProxyMode);
        lastReportMs = millis();

        uint32_t tsSec = getEpochSec();
        uint64_t tsMs = static_cast<uint64_t>(tsSec) * 1000ULL;

        JsonDocument doc;
        String msgId = String(tsSec) + String(millis() % 1000);
        doc["msgId"] = msgId;
        doc["time"] = tsMs;

        JsonObject data = doc["data"].to<JsonObject>();

        // A. Core Power & Status DPs
        data["ups_power_switch"] = snap.outputEnabled;
        data["force_shutdown"] = false;
        data["cancel_shutdown"] = false;
        data["output_enabled"] = snap.outputEnabled;
        data["pc_online"] = currPcOnline;

        // B. Live Telemetry DPs
        data["grid_voltage"] = serialized(String(snap.gridVoltage, 1));
        data["output_voltage"] = serialized(String(snap.outputVoltage, 1));
        data["load_pct"] = snap.loadPct;
        data["battery_pct"] = snap.batteryPct;
        data["battery_voltage"] = serialized(String(snap.batteryVoltage, 2));
        data["temperature_c"] = serialized(String(snap.temperatureC, 1));
        data["ups_mode"] = snap.upsModeStr();
        data["utility_fail"] = snap.utilityFail;
        data["battery_low"] = snap.batteryLow;

        // C. Diagnostic, Audio & Outlet DPs
        data["buzzer_mute"] = !snap.beeperOn;
        data["battery_test_10s"] = snap.testInProgress;
        data["deep_battery_test"] = false;
        data["cancel_test"] = false;
        data["outlet_1_switch"] = snap.outlet1On;
        data["outlet_2_switch"] = snap.outlet2On;

        String payload;
        serializeJson(doc, payload);

        String topic = "tylink/" + deviceId + "/thing/property/report";
        bool ok = mqttClient.publish(topic.c_str(), payload.c_str());
        if (!ok) {
            lastError = "Publish to property/report failed";
        } else {
            hasPublishedBaseline = true;
            prevUtilityFail = snap.utilityFail;
            prevBatteryLow = snap.batteryLow;
            prevOutputEnabled = snap.outputEnabled;
            prevPcOnline = currPcOnline;
            prevUpsFailed = snap.upsFailed;
            prevAvrActive = snap.avrActive;
            prevBeeperOn = snap.beeperOn;
            prevTestInProgress = snap.testInProgress;
            prevOutlet1On = snap.outlet1On;
            prevOutlet2On = snap.outlet2On;
            prevBatteryPct = snap.batteryPct;
            prevLoadPct = snap.loadPct;
            prevGridVoltage = snap.gridVoltage;
            prevOutputVoltage = snap.outputVoltage;
            prevBatteryVoltage = snap.batteryVoltage;
            prevTemperatureC = snap.temperatureC;

            time_t now = time(nullptr);
            if (now > 1700000000) {
                uint32_t today = static_cast<uint32_t>(now / 86400UL);
                if (lastPublishEpochDay != today) {
                    messagesToday = 0;
                    lastPublishEpochDay = today;
                }
            }
            messagesToday++;
            messagesSession++;
            lastPublishReason = (reason != nullptr && reason[0] != '\0') ? String(reason) : String("manual");

            if (publishCb) {
                publishCb();
            }
        }
        return ok;
    }

    void updateContextState(const UpsTelemetrySnapshot& snap, bool isProxyMode) {
        latestSnap = snap;
        latestProxyMode = isProxyMode;
    }

private:
    WiFiClientSecure tlsClient;
    PubSubClient mqttClient;
    DiagLogger* log = nullptr;
    UpsCommandExecutorFn execCmd = nullptr;
    TuyaStateCallbackFn stateCb = nullptr;
    TuyaPublishCallbackFn publishCb = nullptr;

    bool enabled = false;
    bool pausedFlag = false;
    TuyaConnState connState = TUYA_STATE_DISABLED;
    String region = "eu";
    String productId = "";
    String deviceId = "";
    String deviceSecret = "";
    String offMode = "SOFF";
    int interlockPct = 8;
    String reportProfile = "eco";
    uint32_t heartbeatSec = 900;
    String lastError = "Idle";

    uint32_t retryCount = 0;
    unsigned long nextRetryMs = 0;
    unsigned long lastReportMs = 0;

    bool hasPublishedBaseline = false;
    bool prevUtilityFail = false;
    bool prevBatteryLow = false;
    bool prevOutputEnabled = false;
    bool prevPcOnline = false;
    bool prevUpsFailed = false;
    bool prevAvrActive = false;
    bool prevBeeperOn = false;
    bool prevTestInProgress = false;
    bool prevOutlet1On = true;
    bool prevOutlet2On = true;
    int prevBatteryPct = 0;
    int prevLoadPct = 0;
    float prevGridVoltage = 0.0f;
    float prevOutputVoltage = 0.0f;
    float prevBatteryVoltage = 0.0f;
    float prevTemperatureC = 0.0f;

    uint32_t messagesToday = 0;
    uint32_t messagesSession = 0;
    uint32_t lastPublishEpochDay = 0;
    String lastPublishReason = "none";

    UpsTelemetrySnapshot latestSnap;
    bool latestProxyMode = false;

    static String normalizeReportProfile(const String& p) {
        if (p == "balanced" || p == "live" || p == "eco") {
            return p;
        }
        return "eco";
    }

    void transitionState(TuyaConnState newState, const char* reason = nullptr) {
        if (connState != newState) {
            connState = newState;
            if (stateCb) {
                stateCb(connState, reason ? reason : "");
            }
        }
    }

    unsigned long calculateBackoffMs(bool isAuthFail) {
        if (isAuthFail) {
            return 60000UL; // 60s cooldown on credential / authorization rejection
        }
        // Exponential backoff: 3s -> 6s -> 12s -> 24s -> 30s cap
        unsigned long base = 3000UL;
        if (retryCount <= 1) return base;
        unsigned long shift = (retryCount - 1 > 4) ? 4 : (retryCount - 1);
        unsigned long backoff = base * (1UL << shift);
        if (backoff > 30000UL) backoff = 30000UL;
        return backoff;
    }

    static uint32_t getEpochSec() {
        time_t now = time(nullptr);
        if (now > 1700000000) {
            return static_cast<uint32_t>(now);
        }
        return 1700000000 + (millis() / 1000UL);
    }

    static String computeHmacSha256Hex(const String& key, const String& message) {
        byte hmacResult[32] = {0};
#if defined(MBEDTLS_VERSION_MAJOR) && MBEDTLS_VERSION_MAJOR >= 4
        if (psa_crypto_init() == PSA_SUCCESS) {
            psa_key_attributes_t attrs = PSA_KEY_ATTRIBUTES_INIT;
            psa_set_key_usage_flags(&attrs, PSA_KEY_USAGE_SIGN_MESSAGE);
            psa_set_key_algorithm(&attrs, PSA_ALG_HMAC(PSA_ALG_SHA_256));
            psa_set_key_type(&attrs, PSA_KEY_TYPE_HMAC);

            mbedtls_svc_key_id_t keyId = PSA_KEY_ID_NULL;
            if (psa_import_key(&attrs,
                               reinterpret_cast<const uint8_t*>(key.c_str()),
                               key.length(),
                               &keyId) == PSA_SUCCESS) {
                size_t macLen = 0;
                psa_mac_compute(keyId,
                                PSA_ALG_HMAC(PSA_ALG_SHA_256),
                                reinterpret_cast<const uint8_t*>(message.c_str()),
                                message.length(),
                                hmacResult,
                                sizeof(hmacResult),
                                &macLen);
                psa_destroy_key(keyId);
            }
            psa_reset_key_attributes(&attrs);
        }
#else
        mbedtls_md_context_t ctx;
        mbedtls_md_type_t md_type = MBEDTLS_MD_SHA256;

        mbedtls_md_init(&ctx);
        mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(md_type), 1);
        mbedtls_md_hmac_starts(&ctx, reinterpret_cast<const unsigned char*>(key.c_str()), key.length());
        mbedtls_md_hmac_update(&ctx, reinterpret_cast<const unsigned char*>(message.c_str()), message.length());
        mbedtls_md_hmac_finish(&ctx, hmacResult);
        mbedtls_md_free(&ctx);
#endif

        char hexBuf[65];
        for (int i = 0; i < 32; i++) {
            snprintf(&hexBuf[i * 2], 3, "%02x", hmacResult[i]);
        }
        hexBuf[64] = '\0';
        return String(hexBuf);
    }

    void attemptConnect() {
        time_t now = time(nullptr);
        if (now < 1700000000) {
            transitionState(TUYA_STATE_WAITING_NTP, "waiting_for_clock");
            lastError = "Waiting for NTP clock sync...";
            return;
        }

        transitionState(TUYA_STATE_CONNECTING, "connecting");

        // Cleanly close any previous half-open TLS socket before reconnecting
        if (mqttClient.connected()) {
            mqttClient.disconnect();
        }
        tlsClient.stop();

        const char* host = getBrokerHost();

        // Explicit DNS verification
        IPAddress brokerIp;
        if (!WiFi.hostByName(host, brokerIp)) {
            retryCount++;
            unsigned long backoff = calculateBackoffMs(false);
            nextRetryMs = millis() + backoff;
            lastError = "DNS resolution failed for " + String(host);
            if (log) {
                log->warn("[TUYA] DNS lookup failed for %s. Retrying in %lu ms (attempt #%u)",
                          host, backoff, retryCount);
            }
            transitionState(TUYA_STATE_RETRY_BACKOFF, "dns_failed");
            return;
        }

        mqttClient.setServer(host, 8883);

        String tsStr = String(static_cast<uint32_t>(now));
        String clientId = "tuyalink_" + deviceId;
        String username = deviceId + "|signMethod=hmacSha256,timestamp=" + tsStr + ",secureMode=1,accessType=1";
        String signContent = "deviceId=" + deviceId + ",timestamp=" + tsStr + ",secureMode=1,accessType=1";
        String password = computeHmacSha256Hex(deviceSecret, signContent);

        if (log) {
            log->info("[TUYA] Connecting to %s (%s):8883 (ClientID: %s, attempt #%u)...",
                      host, brokerIp.toString().c_str(), clientId.c_str(), retryCount + 1);
        }

        if (mqttClient.connect(clientId.c_str(), username.c_str(), password.c_str())) {
            lastError = "None";
            retryCount = 0;
            nextRetryMs = 0;
            String setTopic = "tylink/" + deviceId + "/thing/property/set";
            mqttClient.subscribe(setTopic.c_str());
            if (log) {
                log->info("[TUYA] Connected to TuyaLink MQTT (%s:8883) and subscribed to %s", host, setTopic.c_str());
            }
            transitionState(TUYA_STATE_CONNECTED, "connected");
            if (latestSnap.valid) {
                publishTelemetryReport(latestSnap, latestProxyMode, "connect");
            }
        } else {
            int st = mqttClient.state();
            retryCount++;
            bool isAuthFail = (st == 4 || st == 5); // 4 = MQTT_CONNECT_BAD_CREDENTIALS, 5 = MQTT_CONNECT_UNAUTHORIZED
            unsigned long backoff = calculateBackoffMs(isAuthFail);
            nextRetryMs = millis() + backoff;

            if (isAuthFail) {
                lastError = (st == 4) ? "Authentication rejected: Bad credentials (rc=4)"
                                      : "Authentication rejected: Unauthorized (rc=5)";
                if (log) {
                    log->error("[TUYA] %s! Check ProductID, DeviceID, and DeviceSecret. Next retry in %lu sec",
                               lastError.c_str(), backoff / 1000UL);
                }
                transitionState(TUYA_STATE_AUTH_FAILED, "auth_failed");
            } else {
                lastError = "MQTT connect failed (rc=" + String(st) + ")";
                if (log) {
                    log->warn("[TUYA] Connection to %s:8883 failed (rc=%d). Retrying in %lu ms (attempt #%u)",
                              host, st, backoff, retryCount);
                }
                transitionState(TUYA_STATE_RETRY_BACKOFF, "connect_failed");
            }
            tlsClient.stop();
        }
    }

    void onMqttMessage(char* topic, byte* payload, unsigned int length) {
        if (pausedFlag || payload == nullptr || length == 0 || execCmd == nullptr) return;

        String jsonStr = String(reinterpret_cast<const char*>(payload), length);
        if (log) {
            log->info("[TUYA] Downlink property/set received: %s", jsonStr.c_str());
        }

        JsonDocument reqDoc;
        DeserializationError err = deserializeJson(reqDoc, jsonStr);
        if (err) {
            if (log) log->warn("[TUYA] Invalid JSON in property/set payload");
            return;
        }

        const char* msgId = reqDoc["msgId"] | "";
        JsonObject data = reqDoc["data"].as<JsonObject>();
        if (data.isNull()) return;

        bool anyExecuted = false;

        // 1. Core Power Switch (SON / SOFF or S.2) with Smart Load/Host Interlock
        if (!data["ups_power_switch"].isNull()) {
            bool turnOn = data["ups_power_switch"].as<bool>();
            if (turnOn) {
                if (log) log->info("[TUYA] Executing UPS Power ON ('SON')...");
                execCmd("SON", false);
                anyExecuted = true;
            } else {
                // Enforce Smart Load & Host Interlock
                bool pcActive = isPcOnline(latestSnap, latestProxyMode);
                if (pcActive) {
                    lastError = "Blocked ups_power_switch=false: PC online or load > " + String(interlockPct) + "%";
                    if (log) {
                        log->warn("[TUYA] INTERLOCK BLOCKED ups_power_switch=false! (ProxyMode=%d, Load=%d%% > %d%%). Use force_shutdown to override.",
                                  latestProxyMode ? 1 : 0, latestSnap.loadPct, interlockPct);
                    }
                } else {
                    if (log) log->info("[TUYA] Interlock passed (PC offline). Executing UPS Power OFF ('%s')...", offMode.c_str());
                    execCmd(offMode, false);
                    anyExecuted = true;
                }
            }
        }

        // 2. Force Shutdown Override (Bypasses Load/Host Interlock)
        if (data["force_shutdown"].is<bool>() && data["force_shutdown"].as<bool>()) {
            if (log) log->warn("[TUYA] FORCE SHUTDOWN triggered! Dispatching '%s'...", offMode.c_str());
            execCmd(offMode, false);
            anyExecuted = true;
        }

        // 3. Cancel Shutdown
        if (data["cancel_shutdown"].is<bool>() && data["cancel_shutdown"].as<bool>()) {
            if (log) log->info("[TUYA] Cancelling UPS shutdown ('CS')...");
            execCmd("CS", false);
            anyExecuted = true;
        }

        // 4. Buzzer Mute Toggle
        if (!data["buzzer_mute"].isNull()) {
            bool wantMute = data["buzzer_mute"].as<bool>();
            bool currentlyMuted = !latestSnap.beeperOn;
            if (wantMute != currentlyMuted) {
                if (log) log->info("[TUYA] Toggling UPS beeper ('Q')...");
                execCmd("Q", false);
                anyExecuted = true;
            }
        }

        // 5. Battery Self-Tests
        if (data["battery_test_10s"].is<bool>() && data["battery_test_10s"].as<bool>()) {
            if (log) log->info("[TUYA] Starting 10-second battery test ('T')...");
            execCmd("T", false);
            anyExecuted = true;
        }
        if (data["deep_battery_test"].is<bool>() && data["deep_battery_test"].as<bool>()) {
            if (log) log->info("[TUYA] Starting deep battery test ('TL')...");
            execCmd("TL", false);
            anyExecuted = true;
        }
        if (data["cancel_test"].is<bool>() && data["cancel_test"].as<bool>()) {
            if (log) log->info("[TUYA] Cancelling battery self-test ('CT')...");
            execCmd("CT", false);
            anyExecuted = true;
        }

        // 6. Programmable Outlet Groups
        if (!data["outlet_1_switch"].isNull()) {
            bool on = data["outlet_1_switch"].as<bool>();
            execCmd(on ? "SKON1" : "SKOFF1", false);
            latestSnap.outlet1On = on;
            anyExecuted = true;
        }
        if (!data["outlet_2_switch"].isNull()) {
            bool on = data["outlet_2_switch"].as<bool>();
            execCmd(on ? "SKON2" : "SKOFF2", false);
            latestSnap.outlet2On = on;
            anyExecuted = true;
        }

        // Send TuyaLink set_response ACK
        JsonDocument ackDoc;
        ackDoc["msgId"] = msgId;
        ackDoc["time"] = static_cast<uint64_t>(getEpochSec()) * 1000ULL;
        ackDoc["code"] = 0;
        String ackPayload;
        serializeJson(ackDoc, ackPayload);
        String ackTopic = "tylink/" + deviceId + "/thing/property/set_response";
        mqttClient.publish(ackTopic.c_str(), ackPayload.c_str());

        // Immediately refresh Q1 telemetry and publish updated DPs back to Tuya
        if (anyExecuted) {
            String q1Raw = execCmd("Q1", false);
            latestSnap.parseQ1Response(q1Raw);
            publishTelemetryReport(latestSnap, latestProxyMode, "command_ack");
        }
    }
};
