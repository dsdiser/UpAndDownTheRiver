# Code review follow-up

Prioritized items from the repository review. Check items off as they are completed.

## High priority

- [x] **Keep other players’ cards private.** Game-state sync now carries only the recipient's hand and is sent separately to each room member.
- [ ] **Resolve tricks and update scores.** Card play advances through a fixed turn order, but the server does not choose a trick winner, clear the trick, or update scores. Define the scoring rules and add game-loop tests. See `worker/room-do.ts:201`.
- [x] **Reshuffle between rounds.** Each completed round now starts from a fresh deck shuffled with a round-specific seed, preventing the draw pile from shrinking across rounds.
- [ ] **Handle reconnects and departures without duplicate seats or stuck turns.** A rejoining user can be added again under a new socket, and a departed player is removed from turn order only when a new player joins at a round boundary. Deduplicate membership by user and define how to handle players leaving mid-game. See `worker/room-do.ts:323` and `worker/helpers/room-do-helpers.ts:288`.
- [ ] **Repair WebSocket reconnect lifecycle.** Reconnect currently happens only when the close reason is `retry`, which is used during cleanup; normal disconnects are not retried, and cleanup can schedule a reconnect after unmount. Add explicit intentional-close handling and reconnect on unexpected closure. See `client/hooks/useWebsocket.tsx:185`.
- [ ] **Validate identity and card legality on the server.** Messages trust their client-supplied `userId`, and legal-card rules are enforced only in the client UI. Bind identity to the socket and validate each move against authoritative game state. See `worker/room-do.ts:177`.

## Medium priority

- [ ] **Make mock-ID assignment safe for simultaneous tab startup.** The local-storage claim is a check-then-write sequence, so concurrent tabs may race for the same ID. Use cross-tab coordination and test opening duplicated tabs at the same time. See `client/hooks/useDiscordSdk.tsx:41`.
- [ ] **Replace stale WebSocket tests.** The route test imports a removed `rooms` export and exercises the old `/ws` route; the Miniflare test uses `/ws` and expects a `joined` message not emitted by the current server; the hibernation mock lacks current storage and attachment methods. Rewrite these against the current Durable Object flow. See `worker/tests/websocket-integration.test.ts:19`, `worker/tests/miniflare-room-do.integration.test.ts:20`, and `worker/tests/room-do-hibernation.test.ts:14`.

## Test coverage to add

- [ ] Server tests for private per-player state sync, valid/invalid bets, turn order, legal/illegal cards, trick scoring, deck exhaustion, round transitions, and game end.
- [ ] Durable Object tests for duplicate joins, reconnects, last-player disconnect cleanup, mid-game departures, late joiners, and hibernation rehydration.
- [ ] Client tests for unexpected WebSocket closure/reconnect, state synchronization after reconnect, and mock-ID uniqueness across duplicated tabs.
- [ ] OAuth endpoint tests for malformed requests and Discord token-exchange failures.

