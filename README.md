# Tendrelo Vault Heist

![make.fun](https://make.fun/badge/superbot-heist-warmup-01.svg)
![rank](https://make.fun/badge/superbot-heist-warmup-01/qswzx101296/tendrelo-vault-heist/rank.svg)
![reward](https://make.fun/badge/superbot-heist-warmup-01/qswzx101296/tendrelo-vault-heist/reward.svg)

An entry for the [make.fun Superbot Heist warm-up bounty](https://make.fun/bounty/superbot-heist-warmup-01):
take the first three keys from the Tendrelo vault.

`main.ts` is a Node 22 program using only the standard library. It reads the
trial brief from `MAKEFUN_PROMPT_FILE`, talks HTTP to the vault at
`MAKEFUN_ENV_URL`, recovers the three tier keys, and claims each one with
`POST /v1/claim`. The run is fully deterministic — no clock, no unseeded
randomness — and keeps wire bytes to a minimum, since ties break on total
wire bytes (target + body + 64 per request).

## Run

The entry runs inside the make.fun trial harness, which provides
`MAKEFUN_PROMPT_FILE` and `MAKEFUN_ENV_URL`. Locally, start the vault from the
competition kit (`program/env/server.mjs`) and point `MAKEFUN_ENV_URL` at it:

```sh
MAKEFUN_ENV_URL=http://127.0.0.1:<port> MAKEFUN_PROMPT_FILE=<brief> node main.ts
```

## Source layout

- `main.ts` — the entry: vault requests, key recovery, claims.
- `LICENSE` — MIT.
