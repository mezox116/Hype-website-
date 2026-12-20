"""
Hype website <-> BombSquad server bridge
========================================
Put this file in your BombSquad server's  ba_root/mods/  folder.

Every 30 seconds it sends the website: who is online, max players, map and
game mode.  The website answers with any messages staff queued from the panel
and this script shows them in-game.

SETUP (one copy of this file per game server, only SERVER_ID differs)
  1. Fill in SITE_URL and BRIDGE_KEY below
     (both are shown in the website's staff panel -> "Link the BombSquad server").
  2. Set SERVER_ID to one of:  soccer1 | private | teams
  3. Start it ONE of these two ways:
       a) As a plugin: add  hype_site_bridge.Plugin  to your server's plugin list.
       b) From your own mod code, once the app is running:
              import hype_site_bridge; hype_site_bridge.start()

It never blocks the game (network work happens in a background thread) and every
error is swallowed so it can't crash your server.
"""
import json
import threading
import urllib.request

# ----------------------------- CONFIG --------------------------------
SITE_URL = "http://localhost:3000"      # your website address, no trailing slash
BRIDGE_KEY = "PUT-THE-KEY-FROM-THE-STAFF-PANEL-HERE"
SERVER_ID = "soccer1"                    # soccer1 | private | teams
INTERVAL = 30                            # seconds between updates
# ---------------------------------------------------------------------

try:                                    # BombSquad 1.7.30+
    import babase as _base
    import bascenev1 as bs
except ImportError:                     # older builds
    import ba as _base                  # type: ignore
    import ba as bs                     # type: ignore

_timer = None


def _snapshot():
    """Runs on the game (logic) thread."""
    players = []
    try:
        for r in bs.get_game_roster():
            name = r.get("display_string") or ""
            if not name:
                names = [p.get("name_full", "") for p in r.get("players", [])]
                name = ", ".join(n for n in names if n)
            if name:
                players.append(name)
    except Exception:
        pass

    max_players = 0
    try:
        max_players = int(bs.get_public_party_max_size())
    except Exception:
        pass

    map_name, mode = "", ""
    try:
        act = bs.get_foreground_host_activity()
        if act is not None:
            mode = type(act).__name__
            try:
                map_name = act.map.getname()
            except Exception:
                pass
    except Exception:
        pass

    return {"server": SERVER_ID, "players": players, "max": max_players,
            "map": map_name, "mode": mode}


def _show(msg):
    """Runs on the game thread."""
    try:
        try:
            bs.broadcastmessage(msg, color=(0.35, 0.75, 1.0))
        except AttributeError:
            bs.screenmessage(msg, color=(0.35, 0.75, 1.0))
    except Exception:
        pass


def _post(data):
    """Runs in a background thread."""
    try:
        req = urllib.request.Request(
            SITE_URL.rstrip("/") + "/api/bridge/status",
            data=json.dumps(data).encode(),
            headers={"Content-Type": "application/json", "X-Bridge-Key": BRIDGE_KEY},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8) as r:
            reply = json.loads(r.read().decode())
        for msg in reply.get("commands", []):
            _base.pushcall(lambda m=msg: _show(m), from_other_thread=True)
    except Exception:
        pass


def _tick():
    try:
        data = _snapshot()
        threading.Thread(target=_post, args=(data,), daemon=True).start()
    except Exception:
        pass


def start():
    """Begin sending status updates. Safe to call more than once."""
    global _timer
    if _timer is not None:
        return
    try:
        _timer = bs.AppTimer(INTERVAL, _tick, repeat=True)
    except AttributeError:                      # very old API
        _timer = bs.Timer(INTERVAL, _tick, repeat=True, timetype=bs.TimeType.REAL)
    _tick()


class Plugin(_base.Plugin):
    """Option (a): list this class in your server's plugins."""

    def on_app_running(self) -> None:
        start()
