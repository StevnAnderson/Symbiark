# Symbiark

A peaceful space terraforming idle incremental game prototype.

## Structure

- `index.html` — app entry point (Surge.sh publish root)
- `css/style.css` — styles
- `js/game.js` — game state and loop
- `assets/` — images/audio (future)

## Run locally

Open `index.html` in a browser, or serve the folder with any static server.

## Deploy to Surge.sh

```bash
npm install --global surge
surge .
```

When prompted, publish the project root (`C:\gitrepos\Symbiark`) and choose a domain like `symbiark.surge.sh`.

## Next steps

- Re-theme prototype from "Sector Idle: Frontier" to the Symbiark concept (ship/probe, terraforming, peaceful symbiosis)
- Add save/load (localStorage)
- Add mobile packaging (Capacitor) for Android
