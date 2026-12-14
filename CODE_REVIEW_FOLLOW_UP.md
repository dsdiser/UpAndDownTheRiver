# Code review follow-up

This list tracks the remaining work from the repository review.

## Remaining verification

- [ ] **Browser recovery from a network outage.** Refresh and seat recovery were checked in a live two-tab game. Retry backoff and cancellation are covered with simulated socket closures. Verify an unexpected transport loss and recovery in a live browser.
- [ ] **OAuth endpoint failures.** Cover malformed requests and failed Discord token exchanges.
