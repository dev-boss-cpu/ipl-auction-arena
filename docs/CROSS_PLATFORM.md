# Cross-platform plan (section 22 of the brief)

**Decision for this release:** web first, Flutter later, as the project owner chose. Everything platform-specific sits on top of an unchanged, platform-independent backend: REST + Socket.IO with one authoritative auction engine.

## Available today
- **Any device with a browser:** Android, iPhone, iPad, Windows and macOS all join the same rooms. Cross-platform multiplayer works now.
- **Installable PWA:** manifest, icon and service worker. "Add to Home Screen" or "Install app" gives a standalone, full-screen window, and the player database stays browsable offline (IndexedDB plus a service-worker cache).
- **Dedicated layouts:** a desktop hall with three panels; a mobile-landscape HUD with collapsible franchise and stats drawers and a bottom touch bar (BID, jump bids, Pass, auto-bid); and a portrait layout with a compact stage, tabs and a fixed bid bar. Safe areas are respected, touch targets are at least 44 px, large bids need a hold to confirm, and phones vibrate on events.
- **Desktop:** mouse plus customizable shortcuts (Space, Enter, Esc, Tab, M, B), suppressed while typing.
- **Backgrounding:** the server keeps running the auction, and a returning client re-syncs on `visibilitychange` and `online`.

## Next phase: Flutter app (Android, iOS, Windows, macOS)
- `apps/mobile` (Flutter 3.x, Dart): `socket_io_client` with the same protocol (`room:join`, `bid {seq, amountLakh, basisLakh, clientBidId}`, `state`); `dio` for REST; `hive` for the offline player DB; `flutter_secure_storage` for the token; `HapticFeedback`; and `audioplayers` with exported versions of the synthesized sounds.
- Port the shared logic the client needs for display (ladder, formatting, demand analysis) to Dart, or fetch it from a small `/api/rooms/:code/analysis` endpoint (already present).
- Builds: Android APK/AAB (`flutter build apk|appbundle`); iOS (`flutter build ipa`, then TestFlight via Xcode or Transporter); Windows (`flutter build windows`, packaged with MSIX or Inno Setup); macOS (`flutter build macos`, then signed, notarized and shipped as a DMG). iOS and macOS builds need a Mac with Xcode; Windows builds need Windows. They can't be produced on Linux.
- Push notifications (FCM/APNs) for "your turn" and "auction starting" alerts would need a notification service and user consent. Not started.

### Test matrix still to run on real devices
Android host plus iPhone, Windows and Mac joiners in one room; touch, mouse and keyboard bidding; landscape and portrait; backgrounding; reconnection; no accidental bids; no clipping on small screens; performance on a mid-range Android phone. The automated socket test covers the protocol side with four concurrent clients.
