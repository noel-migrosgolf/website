# BoFa Minigolf – Winter-Edition

Website mit Anmeldeformular für den BoFa-Minigolf-Anlass (13.02.2027, Breitfeld).

- `public/` – Website (HTML/CSS/JS)
- `server.js` – Express-Server, speichert Anmeldungen in Postgres
- `/admin` – Übersicht aller Anmeldungen (Basic Auth, Passwort = `ADMIN_PASSWORD`)
- `/admin/export.csv` – CSV-Export (Excel-tauglich, Semikolon)

## Umgebungsvariablen

| Variable | Zweck |
| --- | --- |
| `DATABASE_URL` | Postgres-Verbindung (Render: interne URL) |
| `ADMIN_PASSWORD` | Passwort für `/admin` |
| `PGSSL` | `true`, falls die externe DB-URL mit SSL genutzt wird |

## Lokal starten

```bash
npm install
DATABASE_URL=postgres://... ADMIN_PASSWORD=geheim npm start
```
