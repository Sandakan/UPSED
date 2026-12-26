#pragma once

#include <Arduino.h>

bool isSupportedUpsBaud(uint32_t baud);
bool reconfigureUpsUart(uint32_t baud);
String executeUpsCommand(const String& rawCmd, bool isStandalonePoll = false);
