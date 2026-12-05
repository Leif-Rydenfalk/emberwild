# Emberwild — Official Steam Launch Kit (Publisher: Leif Rydenfalk)

Ready to ship to Steam the moment your Steamworks Partner AppID is issued:

## 1. One-Time Legal & Payment Step (Leif Only)
1. Sign in / register at https://partner.steamgames.com/ under **Leif Rydenfalk**.
2. Pay the one-time $100 USD Steam Direct App Fee (recouped after $1,000 gross sales) and complete tax/payout verification.
3. Copy your assigned **AppID** (e.g. `APP_ID`) and create one Windows/macOS/Linux Depot (`DEPOT_ID = APP_ID + 1`).

## 2. Automated Upload via SteamCMD
```bash
# Replace YOUR_APP_ID and YOUR_DEPOT_ID in steam-release/app_build.vdf & depot_build.vdf
steamcmd +login <YOUR_STEAMWORKS_BUILD_ACCOUNT> +run_app_build "$(pwd)/steam-release/app_build.vdf" +quit
```

## 3. Store Page Copy (Ready to Paste)
- **Title:** Emberwild
- **Developer / Publisher:** Leif Rydenfalk (ce-net)
- **Short Description:** Explore an atmospheric open-source 3D dark-fantasy voxel world with real-time Rust multiplayer, procedural raytraced acoustics powered by Harmony, and full community modding.
- **Tags:** Open World Survival Craft, Voxel, Dark Fantasy, Multiplayer, Sandbox, Moddable, Procedural Generation, Indie
- **Screenshots:** `steam-release/screenshots/` (1920x1080 verified captures)
