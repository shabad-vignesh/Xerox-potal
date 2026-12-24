# PrintDrop

Customers scan a shop’s QR code and send files from their browser. The shopkeeper receives a live queue, previews each file and prints without saving a local copy first.

## Run on Windows

Use Node.js 22.13 or later with npm. In PowerShell, open the project folder and run the following commands.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [PrintDrop](http://127.0.0.1:3000/). Press **Ctrl+C** to stop the server. Rebuild after frontend changes.

For development, stop the regular server and run `npm.cmd run dev`. Open [Vite on port 5173](http://127.0.0.1:5173/). It forwards API calls to port 3000. Run `npm.cmd test` for integration tests using temporary databases.

## Try a print request

1. The first local visit opens an isolated demo with fictional files. Signing out or switching accounts deletes that demo. For a persistent shop, use the top-right account menu to [register](http://127.0.0.1:3000/register) or [sign in](http://127.0.0.1:3000/login).
2. Open [Shop QR](http://127.0.0.1:3000/qr) and copy the customer link (`/s/:token`). Open it in a second tab. Customers need only a name and files. They can request colour or black and white, 1–99 copies, a page range and instructions.
3. Return to the live queue. Preview each file, check the requested pages and select **Print**. Choose the printer, colour and copies in the browser dialog. Confirm the physical output before marking the request completed. Delete individual files or the whole request when finished.

## Scan from a phone

The default address works only on the host computer. For a test on trusted Wi-Fi, stop the server and run `npm.cmd run start:lan`. This listens on all network interfaces over plain HTTP. Use sample files. Connect both devices to the same network, reopen the QR page and scan the refreshed code. If the wrong adapter is selected, set `$env:PUBLIC_URL = 'http://192.168.1.20:3000'` with the computer’s actual Wi-Fi address before starting.

## Limits and privacy

- Each request accepts up to five files, 10 MiB each and 25 MiB total. Use unprotected PDFs up to 500 pages or JPG/PNG images up to 40 megapixels.
- The server stores accounts, sessions and file contents in `data/print.sqlite`. Set `DATA_DIR` to change the private storage directory. Keep it outside `dist`. Requests expire 24 hours after submission. Cleanup runs at startup and every minute.
- Anyone with the shop link can submit. Only the authenticated shop can read its queue. Reset the link to invalidate old QR codes and replace printed copies.

Before a public pilot, configure HTTPS and a stable `PUBLIC_URL`, restrict database access, review backups and retention, and assess malware scanning. File validation and rate limits are included. Test printer settings, queue volume and turnaround time with a shop before expanding.
