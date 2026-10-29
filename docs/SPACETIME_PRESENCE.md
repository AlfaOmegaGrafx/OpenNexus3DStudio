# Space-Time Presence (fabric service)

OMB-aligned co-presence for `/spacetime-xr` (and later SpaceTimeHost).

## MSF

`GET /fabric/sneeze.msf` declares a **name-keyed** `Services.Presence` object (not an array):

| Field | Meaning |
|-------|---------|
| `sNamespace` | `com.opennexus.spacetime` |
| `sService` | `websocket` |
| `sConnect` | `wss://<browser-host>:8470/presence` |
| `sProtocol` | `spacetime-presence/v1` |
| `sSpace` | `y-up` (fabric metres; Z-up hosts convert) |
| `sRoom` | `<company>/scene-<rootIx>` |

## Run

**DGX** (engine side):

```bash
cd ~/OpenNexus3DStudio && npm run presence-server
# optional: PRESENCE_PORT=8470
```

**Surface** (Pico reaches Surface LAN only):

```powershell
powershell -File scripts/start-spark-proxies-surface.ps1
```

That starts the MSF and XR proxies, and the presence proxy on `https://192.168.1.32:8471` forwarding to DGX `:8470`. Pico Host connects to `wss://192.168.1.32:8471/presence` and joins room `scene-1` for `sneeze.msf?root=1`. Galaxy on Vite `:3000` uses `/__presence`, which forwards to the same DGX server.

Restart MSF after mapbase changes: `bash MSF_Map_Svc/scripts/run-msf-map-svc.sh --restart`

## Client

`/spacetime-xr` reads `Services.Presence`, joins the room, publishes walker pose (~20 Hz), and draws remote capsules. Local file/blob VRMs are **uploaded once** via `PUT /presence/avatar/:clientId` (Vite: `/__presence/avatar/:id`); peers fetch that URL and upgrade capsule → VRM.

In XR **third-person walk-around** and **avatar-move**, peers also receive a second pose (`viewP` / `viewYaw`): a viewpoint capsule with a scared-ghost face (black eyes + squiggly mouth on the peer’s capsule color) so the walked viewpoint stays visible even when far from the planted body.

Override: `?presenceUrl=wss://…`.

Hard-refresh the existing `/spacetime-xr` tab after sync — do not open a new Studio tab.

## Connect URL (browser)

On Surface Vite (`:3000`), the client uses **same-origin** `wss://<host>:3000/__presence`
(Vite proxies WS + avatar HTTP to DGX `:8470`). That avoids a separate Surface `:8470` process for Galaxy.
`Services.Presence.sConnect` (`:8470`) remains for SpaceTimeHost / non-Vite hosts.

