// Probe: does a default argument survive the Arduino IDE's generated prototypes,
// when the function is defined after its first use? (The course tells you to avoid it.)
void setup() {
  at("x");
}
void loop() {}
bool at(const char *cmd, unsigned long timeoutMs = 1000) {
  return cmd != nullptr && timeoutMs > 0;
}
