# Code review follow-up

This list tracks the remaining work from the repository review.

## High priority

- [ ] **Verify player identity at join.** The server binds moves to the joined socket, but trusts the ID supplied at join. Verify the player's identity before binding a socket, replacing an existing connection, or returning a private hand.
- [ ] **Handle players who do not return.** Give remaining players a way to end a stalled game. Decide how seats and scoring should work before offering an option to continue.

## Medium priority

- [ ] **Make mock ID assignment safe when tabs start together.** The local storage claim reads and writes in separate steps. Coordinate claims across tabs and test opening simultaneous duplicates. See `client/hooks/useDiscordSdk.tsx`.

## Remaining verification

- [ ] **Room cleanup in the Durable Object runtime.** Exercise alarm expiry, hibernation rehydration, and concurrent joins or disconnects. Verify that a reconnect and cleanup cannot race. Miniflare covers socket replacement and clean disconnect and rejoin, while unit tests cover expiry and rehydration separately.
- [ ] **Browser reconnect flow.** Test automatic backoff after an unexpected close, cancellation on unmount or room change, and state restoration after a refresh in a live multiplayer room.
- [ ] **OAuth endpoint failures.** Cover malformed requests and failed Discord token exchanges.
