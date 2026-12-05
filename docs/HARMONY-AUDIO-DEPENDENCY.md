# Harmony — External Real-Time Audio Synthesis Dependency

Emberwild uses **[Harmony](https://github.com/Leif-Rydenfalk/harmony)** (`https://music.ce-net.com`) as an **independent, open-source (MIT) external dependency** for real-time audio synthesis, procedural acoustics, modular synth sound design, and soundtrack production.

- **Repository:** `https://github.com/Leif-Rydenfalk/harmony`
- **Live Hub & MCP Server:** `https://music.ce-net.com` (`https://music.ce-net.com/mcp`)
- **Ownership boundary:** Harmony is a standalone project and is **not** owned by Emberwild. Emberwild consumes Harmony strictly via its open dependency (`package.json -> dependencies.harmony`) and open WebAudio/WASM/MCP protocols.
