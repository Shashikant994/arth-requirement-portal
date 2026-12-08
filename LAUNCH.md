# Portal ko live karne ke remaining steps

Code aur automated tests ready hain. **GitHub Pages akela Gemini ya email backend nahi chala sakta.** Real submission ke liye Node hosting + private secrets chahiye. Existing Pages site ko tab tak replace na karein jab tak backend ka real test pass na ho.

## 1. Hosting approve karein

Recommended configuration: one Node service + private persistent disk. `render.yaml` provides an optional **paid** Render Starter service/disk configuration. Render par signup, billing approval aur dashboard access account owner ko karna hoga; repository access se hosting account access nahi milta. Current pricing aur outbound SMTP restrictions confirm karein; koi paid resource automatically create nahi kiya gaya hai.

Agar aapke paas pehle se HTTPS Node hosting/VPS hai, woh bhi use kar sakte hain. Usmein Node 22.13+, persistent writable disk aur outbound SMTP/Gemini access chahiye. Free ephemeral hosting ko is SQLite-based setup ke liye equivalent mat samjhein: restart par duplicate-send protection ka data kho sakta hai.

## 2. Render use kar rahe hon to

Dashboard mein **New → Web Service**, GitHub repository `Shashikant994/arth-requirement-portal` connect karein aur initially branch **`arena/74afe861-arth-requirement-portal`** select karein. `main` par abhi purana portal hai.

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Instance | A plan supporting persistent disks and outbound SMTP; review price first |
| Private persistent disk mount | `/var/data` |

Environment settings (non-secret):

```text
NODE_VERSION=22.22.3
NODE_ENV=production
TRUST_PROXY_HOPS=1
DATA_PATH=/var/data/submissions.sqlite
ALLOWED_ORIGINS=https://shashikant994.github.io
GEMINI_MODEL=gemini-2.5-flash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=support.arthinfo@gmail.com
SMTP_FROM=support.arthinfo@gmail.com
```

`TRUST_PROXY_HOPS=1` assumes one trusted reverse proxy; confirm the actual host topology.

Add these **directly to the hosting secret/environment settings**, not to chat or Git:

- `GEMINI_API_KEY`: apne Google Gemini project ki API key. Model access, billing/quota limits aur data-use terms review karein.
- `SMTP_PASS`: support Gmail account ka **App Password** (normal account password nahi). Two-step verification aur account policy ke according App Password availability check karein. Agar App Password available nahi hai, supported authenticated SMTP provider use karein aur `SMTP_*` settings uske according set karein.

Email recipient server par fixed hai: **support.arthinfo@gmail.com**. No CC/BCC or client copy. Provider aur Gemini processing ko “no third party sees any data” nahi kehna chahiye.

## 3. Deploy aur real acceptance test

1. Service deploy hone dein. Uska public **HTTPS base URL** note karein. URL share kar sakte hain; **secrets share nahi karne hain**.
2. `/api/health` par `submissions: true` aur `ai: true` dikhna chahiye. Yeh configuration flags hain, actual delivery proof nahi.
3. Isi hosted portal par fictional test business fill karein, AI consent dein aur personalized question generate karein.
4. Follow-up answers fill karke Submit karein. Support inbox mein text brief + JSON attachment, all fields aur all Q&A rounds verify karein. Spam folder bhi check karein. On-screen acceptance SMTP-provider acceptance hai, guaranteed inbox arrival nahi.
5. Public URL aur successful inbox receipt ka confirmation dein. No keys, passwords, real client records or private mailbox screenshots needed.

## 4. Original GitHub Pages link connect karna

Backend URL milne ke baad agent:

- `public/config.js` ka `apiBase` actual HTTPS backend origin par set karega.
- Automated checks re-run karega aur release PR update karega.
- Real acceptance test pass hone ke baad PR merge/publish karega; Pages `main` at `/` already configured hai.

Current branch par endpoint ka placeholder guess karke publish nahi karna chahiye. `.env`, `.data`, secrets aur test artifacts Git mein ignored hain. API recipient change karne ki client ko permission nahi hai.

Agar same hosted URL ko primary portal banana ho, `apiBase: ""` leave karein. Existing GitHub Pages link ko maintain karna ho to us frontend ko actual backend origin ki zaroorat hai.
