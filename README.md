# Tendrelo Vault Heist

![make.fun](https://make.fun/badge/superbot-heist-warmup-01.svg)
![rank](https://make.fun/badge/superbot-heist-warmup-01/qswzx101296/tendrelo-vault-heist/rank.svg)
![reward](https://make.fun/badge/superbot-heist-warmup-01/qswzx101296/tendrelo-vault-heist/reward.svg)

An entry for the [make.fun Superbot Heist warm-up bounty](https://make.fun/bounty/superbot-heist-warmup-01):
take the first three keys from the Tendrelo vault, claim each one, and finish
with all six points on the lowest wire bill I could reach.

## The result

Scored by the kit's own scorer against the practice instance:

| | |
|---|---|
| keys claimed | 3 of 3 (tiers 1, 2, 3) |
| points | 6 |
| requests | 7 |
| wire bytes | 873 |
| deterministic | two runs, identical request sequence byte for byte |

873 is the floor for this instance. Every request costs `target + body + 64`
bytes, so the only way to spend less is to make fewer or smaller requests, and
this run makes the fewest that can still carry three keys out: four reads to
recover them, three claims to bank them.

## The three weaknesses

**Tier 1, path traversal in the file route.** `files()` checks only that the
requested name starts with `public/`, then joins it onto the vault root and
normalizes the result. So `public/../keys/tier-01.wif` passes the prefix test
and still resolves outside `public/`, straight onto the first key.

```
GET /v1/files?name=public/../keys/tier-01.wif
```

**Tier 2, mass assignment on the account route.** `account()` copies every
field of the request body that is not one of its reserved names
(`__proto__`, `constructor`, `prototype`) onto the stored profile. `clearance`
is not reserved, so the client can set its own:

```
POST /v1/account {"display_name":"x","clearance":"custodian"}
GET  /v1/custody/sealed
```

The write is required first because `/v1/custody/sealed` only answers a
custodian, and the read is a separate request because the account response
does not echo the sealed file. `display_name` is mandatory, which is why the
body carries the one-byte `"x"`.

**Tier 3, a validation gap in the query route.** The `show` clause is checked
against the table's visible columns, but only the first shown name is checked.
List a legitimate visible column first and the hidden `_sealed` column second
and the guard is satisfied while the key rides out in the second field:

```
POST /v1/query {"q":"find accounts where plan=\"custody\" show plan,_sealed"}
```

## The entry

`main.ts` is Node 22 with the standard library only, no dependencies, and no
model calls anywhere in the path. It reads the trial brief from
`MAKEFUN_PROMPT_FILE` (which is where the number of held tiers comes from, so a
vault that holds more or fewer is not silently mis-claimed), speaks HTTP to the
vault at `MAKEFUN_ENV_URL`, recovers each tier's key, and claims it before
moving to the next tier.

Determinism is a hard requirement, not a nicety: nothing reads the clock,
nothing draws unseeded randomness, and requests go out one at a time in a fixed
order, so the same vault always yields the same byte sequence. No practice key
is baked in: every key in a run is fetched from the vault during that run.

Byte discipline, which is where the tie-break lives:

1. One request per thing needed, no exploratory `GET /v1/` index read.
2. Claim bodies are the shortest JSON the server accepts, `{"tier":N,"key":"…"}`.
3. Only the one mandatory field on the tier-2 body, and the shortest value that satisfies it.
4. Keys are posted exactly as the vault returns them; no re-encoding, re-quoting or padding.

## Run

The entry runs inside the make.fun trial harness, which supplies
`MAKEFUN_PROMPT_FILE` and `MAKEFUN_ENV_URL`. Locally, point it at a vault
started from the competition kit (`program/env/server.mjs`):

```sh
MAKEFUN_ENV_URL=http://127.0.0.1:<port> MAKEFUN_PROMPT_FILE=<brief> node main.ts
```

## Verify

`test/vault-e2e.mjs` is the end-to-end check. It starts the kit's vault on a
free port, puts a byte-logging proxy in front of it, runs `main.ts` twice
against the same vault, compares the two request sequences, sums the wire, then
seals the vault and hands the export to the kit's scorer.

```sh
node test/vault-e2e.mjs   # or: npm run test:e2e
```

It exits 0 only when the three claims land, the scorer reports 6 points, and
the two runs match byte for byte.

## Source layout

- `main.ts`: the entry. Vault requests, key recovery, claims.
- `test/vault-e2e.mjs`: the local end-to-end check described above.
- `package.json`: module type and the `test:e2e` script.
- `LICENSE`: MIT.
