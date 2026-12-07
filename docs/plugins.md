# Build an add-on for GameFlex

An add-on is an HTTP service maintained in its own repository, packaged in its own Docker image and run in its own container. GameFlex calls it over the Docker network and displays it in **Settings › Add-ons** using the same controls as the rest of the interface.

## Install from GameFlex

Publish the add-on image under a version tag or digest on Docker Hub or GitHub Container Registry. In **Settings › Add-ons**, an administrator can install the image directly or register a repository under **Add a repository** and install a release from its catalog.

GameFlex starts the installed container and connects it to the dedicated add-on network. The add-on listens on port 8080 inside its container. GameFlex starts enabled add-ons when its kernel starts. The installed add-on page lets an administrator enable, disable, restart or uninstall it. Uninstalling removes the container and preserves its data volume. For persistent state, use `/data` and give your image's runtime user write access to that directory. The kernel supplies a separate Docker volume for it.

Declare a Docker `HEALTHCHECK` that succeeds when the manifest is ready to serve. On a start or restart, GameFlex waits for Docker's healthy event for up to 15 seconds before reading the manifest. For an image without a health check, GameFlex reads the manifest once after Docker starts the container.

GameFlex installs only the selected release and keeps its resolved Docker image ID. A registered repository can be refreshed from the add-on settings. Removing a repository from the catalog leaves its installed add-ons available.

### Publish a repository catalog

Serve a JSON file such as `manifest.json` over a public HTTPS origin. Give the repository's URL to the administrator. Each entry describes one add-on and its compatible releases.

```json
{
  "apiVersion": 1,
  "addons": [
    {
      "id": "example",
      "name": "Example inventory",
      "description": "Search an inventory and open records.",
      "versions": [
        {
          "version": "1.0.0",
          "image": "ghcr.io/your-org/gameflex-addon-example:1.0.0",
          "apiVersion": 1
        }
      ]
    }
  ]
}
```

Replace `your-org/gameflex-addon-example` with the image you publish. An add-on release's `apiVersion` must match the HTTP contract supported by GameFlex. Each repository can publish up to 50 add-ons and eight releases per add-on.

## Connect a service managed by your own Compose project

1. Start the add-on from its own repository with Docker Compose. Join the GameFlex Docker network as an external network and give the service a unique DNS name, such as `gameflex-addon-example`. Keep the service's port internal to that network. The complete Docker example is below.
2. Set `GAMEFLEX_ADDONS` for the GameFlex kernel. The Compose file passes the variable to the kernel. Use a JSON object mapping add-on IDs to HTTP or HTTPS origins. For example, this is a line for your GameFlex Compose environment:

   ```dotenv
   GAMEFLEX_ADDONS='{"example":"http://gameflex-addon-example:8080"}'
   ```

   Use only services you operate or explicitly trust. The origin may include a port. Use the root of a dedicated service, with its own network access and storage permissions.
3. Recreate the kernel with `docker compose up -d gameflex-kernel`. Sign in as an administrator, then open **Settings › Add-ons › example** and activate it. Add another entry to the JSON object to connect another service.

GameFlex saves each manually configured activation in `databases/addons.json` in its storage. Changing the origin for an ID requires enabling it again. Administrators can see disabled add-ons and can disable a service even while it is offline. Members see the active add-ons. On servers that support Docker add-on management, the Settings entry is available before the first installation.

## HTTP contract, version 1

### GET /addon.json

Return HTTP 200 with a UTF-8 JSON object. The manifest's `id` must match the configured ID.

```json
{
  "apiVersion": 1,
  "id": "example",
  "name": "Example inventory",
  "version": "1.0.0",
  "description": "Search the example inventory and open a record.",
  "actions": [
    {
      "id": "search",
      "label": "Search",
      "access": "member",
      "fields": [{"id": "query", "label": "Title", "required": true}]
    },
    {
      "id": "details",
      "label": "Details",
      "access": "member",
      "resultOnly": true,
      "fields": [{"id": "item", "label": "Item ID", "required": true}]
    }
  ],
  "pages": [
    {
      "id": "browse",
      "label": "Example inventory",
      "area": "navigation",
      "access": "member",
      "actions": ["search"]
    },
    {
      "id": "inventory-tools",
      "label": "Inventory tools",
      "area": "settings",
      "access": "admin",
      "actions": ["search"]
    }
  ]
}
```

- `apiVersion` is the HTTP contract version. `version` is the add-on's own release.
- IDs begin with a lowercase ASCII letter and use up to 48 lowercase letters, digits or hyphens. Action IDs must be unique within an add-on. Field IDs must be unique within their action.
- `access` is `member` for any signed-in GameFlex member or `admin` for administrators only. GameFlex checks the account and the action on every call.
- `fields` describes text inputs. An action can define up to eight fields. The optional `required` flag rejects empty or whitespace-only values. Each value may contain up to 256 characters.
- Set `resultOnly` when you want users to open an action from a result row. The flag affects presentation. Use `access` to enforce a permission.
- The manifest can include up to 12 actions. Keep the name and labels to 96 characters, the version to 40 and the description to 500.
- An add-on can declare up to eight optional `pages`. Choose `navigation` for a tab in the main interface or `settings` for an entry in Settings. Each page has an ID, a label, an access level and a list of existing actions to render. Add-on pages use the same forms, buttons and result rows as GameFlex.

### POST /actions/{id}

The request body is a JSON object keyed by field ID, such as `{"query":"demo"}`. Use `{}` for an action with no fields. Respond with HTTP 200 and an optional `message` or up to 50 `items`.

```json
{
  "items": [
    {
      "title": "Demo entry",
      "description": "An example result.",
      "action": {"id": "details", "values": {"item": "demo"}}
    }
  ]
}
```

Each item needs a title of up to 160 characters. The description can contain up to 2,000 characters, and the optional message can contain up to 1,000. An item with an eligible action opens that action inside GameFlex. An item without an action displays its title and description. For example, a details action can return `{"items":[{"title":"Demo entry","description":"Example record details."}]}`.

The request limit is 8 KiB. Response limits are 32 KiB for the manifest and 256 KiB for an action. Each request to the service has a four-second timeout. Keep searches bounded and paginate within your own action contract if necessary. Return a short `message` for an ordinary empty search or invalid item ID. GameFlex shows service errors and timeouts as an unavailable add-on.

### Service boundaries

The kernel calls only the origin declared by the server operator and uses fixed manifest and action paths. It sends the action's field values as JSON over a fresh request, and keeps GameFlex's session credentials at the kernel. GameFlex renders labels and results as text using its own components. Redirect responses and incompatible manifests are rejected.

Keep your add-on behind the GameFlex server on a private network. The add-on itself is responsible for protecting its service from direct clients on that network and for validating IDs and values against its own data. Treat the standard contract as a way to present forms and information. GameFlex storage and account access require their own explicit integration.

## Minimal add-on

Create `addon.py` in your own repository. Save the manifest above as `addon.json` beside it. This example uses Python's standard library and returns a demo record.

```python
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MANIFEST = json.loads(Path(__file__).with_name("addon.json").read_text(encoding="utf-8"))


class Addon(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/addon.json":
            self.send_json(200, MANIFEST)
        else:
            self.send_json(404, {"message": "Unknown route."})

    def do_POST(self):
        if self.path not in ("/actions/search", "/actions/details"):
            self.send_json(404, {"message": "Unknown action."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError("Invalid content length")
            values = json.loads(self.rfile.read(length))
            if not isinstance(values, dict):
                raise ValueError("Expected an object")
        except (ValueError, UnicodeError):
            self.send_json(400, {"message": "Invalid request."})
            return

        if self.path == "/actions/search":
            query = values.get("query", "")
            if not isinstance(query, str) or not query.strip():
                self.send_json(400, {"message": "A query is required."})
                return
            items = []
            if query.strip().casefold() in "demo entry":
                items.append({
                    "title": "Demo entry",
                    "action": {"id": "details", "values": {"item": "demo"}},
                })
            self.send_json(200, {"items": items})
        elif values.get("item") == "demo":
            self.send_json(200, {
                "items": [{"title": "Demo entry", "description": "Example record details."}],
            })
        else:
            self.send_json(200, {"message": "Item not found."})


if __name__ == "__main__":
    host = os.getenv("ADDON_HOST", "127.0.0.1")
    port = int(os.getenv("ADDON_PORT", "8080"))
    ThreadingHTTPServer((host, port), Addon).serve_forever()
```

### Package the add-on as a Docker image

In the add-on repository, save this `Dockerfile` beside `addon.py` and `addon.json`.

```dockerfile
FROM python:3.12-alpine
WORKDIR /addon
COPY addon.py addon.json ./
ENV ADDON_HOST=0.0.0.0
EXPOSE 8080
USER 65532:65532
HEALTHCHECK --interval=2s --timeout=2s CMD python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:8080/addon.json', timeout=1).close()"
CMD ["python", "addon.py"]
```

### Run the add-on as its own Compose project

Save this `compose.yml` in the add-on repository. The service name on the Docker network matches the origin used in `GAMEFLEX_ADDONS`.

```yaml
name: gameflex-addon-example

services:
  gameflex-addon-example:
    build: .
    image: gameflex-addon-example:1.0.0
    networks:
      - gameflex

networks:
  gameflex:
    external: true
    name: ${GAMEFLEX_ADDON_NETWORK:-gameflex_addons}
```

Start GameFlex first so its network exists. The standard installation uses `gameflex_addons`. For a custom project or network, set `GAMEFLEX_ADDON_NETWORK` for the add-on's Compose project to the network the GameFlex kernel uses.

From the add-on repository, build and start its container.

```bash
docker compose up -d --build
```

Declare the add-on origin in the GameFlex installation as described above, then enable it in **Settings › Add-ons**. Search for **demo** and open **Demo entry**.

To release an update, change the version in the manifest and the image tag, then run `docker compose up -d --build` in the add-on repository. Keep the service at the same origin to retain its activation. To remove an add-on, deactivate it in GameFlex, then stop its Compose services from the add-on repository.
