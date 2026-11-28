// Probe: [[noreturn]] on a function defined after its first use.
void setup() {
  stopHere();
}
void loop() {}
[[noreturn]] void stopHere() {
  while (true) delay(1000);
}
