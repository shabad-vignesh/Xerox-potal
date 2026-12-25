# PrintDrop (Static Edition)

A **100% static, zero-database** QR-code print queue web app. Customers scan a shop's QR code from their phone and send files directly **browser-to-browser (WebRTC / PeerJS)** into the shopkeeper's open tab—no server, no database, and no cloud file storage.

## How it works

- **No backend / no database:** Builds purely to `dist/` and deploys to Vercel, Netlify, GitHub Pages, or any static host.
- **Local browser storage:** The print queue, file blobs, and shop settings live inside the shopkeeper's browser (`IndexedDB` + `localStorage`). Tabs on the same browser sync instantly via `BroadcastChannel`.
- **Phone-to-PC transfers:** Each shop has a unique peer ID (`/s/:token`). When a customer scans the QR code on their phone, files transfer directly over WebRTC (PeerJS, chunked 64 KiB binary frames) straight into the shopkeeper's browser queue.
- **Built-in preview, print & download:** PDFs, images (`JPG`, `PNG`, `WEBP`, `GIF`, `BMP`, `AVIF`), and text files (`TXT`, `CSV`, `MD`, `JSON`, `LOG`) preview and print right in the browser. All other file types (`DOCX`, `XLSX`, `PPTX`, `ZIP`, etc.) are accepted too and show a **Download file** card so the shopkeeper can open and print them with the appropriate app.
- **Auto-expiry:** Requests and attached blobs expire automatically after 24 hours.

## Run locally

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173).

Other scripts:

- `npm.cmd run build` — build static bundle to `dist/`
- `npm.cmd run preview` — preview the production build locally
- `npm.cmd test` — run unit tests for validation, file signatures, and page-range parsing

## Deploy to Vercel

Push to GitHub and deploy with Vercel—no database setup needed. `vercel.json` builds `dist/` with Vite, adds security headers (CSP, `nosniff`, `Referrer-Policy`), and rewrites all routes to `index.html`.

For maximum reliability on mobile data (4G/5G carrier NAT) and strict campus/office Wi-Fi, see [`.env.example`](.env.example) for optional TURN relay (`VITE_TURN_*`) and custom PeerJS server (`VITE_PEER_*`) variables you can set in Vercel.

## Limits & notes

- Keep the shopkeeper's PrintDrop tab open while customers scan the QR code and upload (Screen Wake Lock is enabled automatically when supported).
- Save your **Shop ID** from **Settings** if you print a QR poster so you can restore the same QR code after clearing browser data or switching computers.
- Each request supports up to 5 files of any type, 10 MiB each, 25 MiB total (unprotected PDFs up to 500 pages, images up to 40 MP).
- Clicking **Open customer page** on the same browser saves straight into `IndexedDB` instantaneously; use an Incognito window or a separate phone to test real WebRTC peer-to-peer transfer.
- Because files are stored locally in the browser, clearing site data deletes the queue.
