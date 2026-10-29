# Thirdweb: what we have vs what we can add

Sources: [thirdweb.com](https://thirdweb.com/), [API reference](https://portal.thirdweb.com/reference), [x402](https://portal.thirdweb.com/x402), [Sign in with Ethereum](https://portal.thirdweb.com/wallets/auth), [Connect Button playground](https://playground.thirdweb.com/wallets/sign-in/button?tab=code), [v5 migration](https://portal.thirdweb.com/react/v5/migrate).

**Updated:** 2026-10-21 — verified against live `src/` + DGX API (do not trust older “not wired” notes).

## Environment

| Variable | Purpose |
|----------|---------|
| `VITE_THIRDWEB_CLIENT_ID` | Frontend (ConnectButton, in-app wallets). Client `.env` / `.env.local`. |
| `VITE_X402_TESTNET` / `VITE_X402_NETWORK` | Client chain hint (Base Sepolia when testnet). |
| `VITE_X402_MAX_VALUE_ATOMIC` | Cap for `wrapFetchWithPayment` (atomic USDC units). |
| `THIRDWEB_SECRET_KEY` | **Server/MCP only** — x402 facilitator + MCP. In `3DAIGC-API/.env`. Never `VITE_` (would ship to the browser). |
| `X402_*` on API | `X402_ENABLED`, `X402_NETWORK`, `X402_PAY_TO`, `X402_ASSET`, `X402_MAX_AMOUNT_REQUIRED`, `X402_RESOURCE` — see `3DAIGC-API/api/x402_gate.py`. |

## Current state in OpenNexus3DStudio (verified 2026-10-21)

| Layer | Status | Notes |
|-------|--------|-------|
| SDK v5 (`thirdweb` package) | Installed | `thirdweb@5.x`, `ethers@6` |
| `ThirdwebProvider` | **Live** | `src/Main.jsx` wraps the app |
| Header **`ConnectButton`** | **Live** | `src/components/ConnectWalletButton.jsx` → `App.jsx` title bar (`.title-wallet-connect`) |
| Landing **`ConnectButton`** | **Live** | `src/pages/Landing.jsx` imports same component |
| AccountContext sync | **Live** | ConnectWalletButton sets `walletAddress` / `connected` / `chain` / `walletType` |
| Payment wallet ref | **Live** | `setPaymentWallet` in `paidApiClient.js` from active wallet |
| Load panel connect | **Live** | `LoadSimple.jsx` — MetaMask + `useConnectModal` for Smart / In-app |
| `paidApiClient` | **Live** | `wrapFetchWithPayment` when wallet + client ID present |
| `taskManager` paid path | **Live (mesh)** | `executeImageTo3D` always `paidPostJson`. Wallet required when `VITE_X402_TESTNET=1` or pay / avatar-from-image flags |
| Legacy managers | Present | `thirdwebSmartWallet.js`, `thirdwebInAppWallet.js`, `thirdwebX402Manager.js`, `x402PaymentHandler.js` — prefer `ConnectButton` + `paidApiClient` for P0 |
| API x402 gate | **Live (1 route)** | `POST …/image-to-textured-mesh` returns **402** unpaid when `X402_ENABLED=1` (proven on DGX 2026-10-21). Other SKU routes not gated yet |

**Bottom line:** Users **can** connect via Thirdweb in OpenNexus 3D today (header Connect). Server gate is on for textured mesh. Remaining P0 work is: always pay on that mesh client path, gate the other two SKUs, then a testnet paid smoke.

### Allowed domains (Wallet Connect)

Add the **browser origin** that serves OpenNexus (not Tailscale MSF). Example DGX Studio: `192.168.1.158:3000`. Surface origins are configured separately by the operator.

---

## Thirdweb platform benefits (beyond what we use today)

| Product | Benefit for this app | We have it? |
|---------|----------------------|------------|
| **Connect Button + in-app wallet** | Email / Google / passkey / phone + MetaMask etc. | **Yes** — header + Landing `ConnectWalletButton` |
| **Account abstraction (gas sponsorship)** | Users mint / pay without holding ETH for gas | Partial in `thirdwebSmartWallet.js` / Load Smart path |
| **x402 payments** | Micropay for 3DAIGC API (`402 Payment Required`) | **API gate live** on image-to-textured-mesh; client `paidApiClient` + avatar-from-image paid path |
| **`wrapFetchWithPayment`** | Auto pay when API returns 402 | **Yes** in `paidApiClient.js` (not the older hand-rolled managers) |
| **Sign in with Ethereum (SIWE)** | Server sessions tied to wallet | Not integrated |
| **Bridge / swap** | Fund wallets in-app before pay | Not used |
| **Insight / RPC** | Managed infra | Not used (public Base RPC in helpers) |
| **Token / contract deploy** | Avatar collections | Mint flows elsewhere; not via Thirdweb deploy APIs |
| **Nexus / AI agent wallets** | Agents that pay for API | Roadmap only |

---

## Integration map (what already exists — don’t re-add)

### 1. Connect (done)

- `thirdwebClient.js` — client, wallets list, P0 chain (Base / Sepolia from env)
- `Main.jsx` — `ThirdwebProvider`
- `ConnectWalletButton.jsx` — official `ConnectButton` + AccountContext + `setPaymentWallet`
- Mounted in `App.jsx` header and `Landing.jsx`

Do **not** rebuild Connect from scratch. Prefer fixing allowlist / client ID / chain env if connect fails.

### 2. x402 (in progress)

- **Server:** `3DAIGC-API/api/x402_gate.py` — verify → settle via Thirdweb facilitator (`x-secret-key`). Headers: `PAYMENT-SIGNATURE` (v2) first, `X-PAYMENT` fallback.
- **Client:** `paidApiClient.js` → `wrapFetchWithPayment`; `taskManager.executeImageTo3D` paid when avatar-from-image / pay flags set.
- **Done (2026-10-21):** `executeImageTo3D` always uses `paidPostJson`.
- **Gap:** Gate remaining P0 API SKU routes; testnet paid settle smoke.

### 3. SIWE (optional, later)

[`ConnectButton` + `auth` callbacks](https://portal.thirdweb.com/wallets/auth) — only if server sessions are required.

### 4. Gas sponsorship (optional)

Enable sponsor gas on smart wallet / Connect when minting on Base.

---

## What not to do

- Do **not** re-add `@thirdweb-dev/react` v4 — project is on unified `thirdweb` v5 only.
- Do **not** use `VITE_THIRDWEB_SECRET_KEY` — Vite exposes `VITE_*` to the browser.
- Do **not** paste project secret / vault keys into chat or tracked docs.
- Do **not** dump `.env` files into agent transcripts — masked SET/length checks only.
- Do **not** run `npm audit fix --force` on wallet deps without testing connect + pay.
- Do **not** point Wallet Connect allowlist at Tailscale MSF (`:8443` Serve) — Connect lives on OpenNexus `:3000` only.

---

## Next implementation tasks (ordered)

1. ~~Client: always `paidPostJson` for image-to-textured-mesh~~ **done 2026-10-21**.
2. API: gate the other two P0 SKU routes the same way.
3. Testnet smoke: connect header wallet (Base Sepolia + USDC) → one paid mesh / avatar-from-image job.
4. Mainnet + hide API Status (WBS 1.5–1.6) after testnet settle works.

Day-to-day track: gitignored `MVP_REVENUE_EVM.md`.
