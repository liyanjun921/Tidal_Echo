"""Scoped cross-origin access for a second cinema frontend."""
import json as jsonlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'examples'))
from backend import app as relay


class FakeCinemaClient:
    def __init__(self, **kwargs):
        self.kwargs = kwargs

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def request(self, method, path, json=None, content=None, headers=None):
        body = json if json is not None else jsonlib.loads(content) if content else None
        return httpx.Response(200, json={"method": method, "path": path, "body": body})


class CinemaScopedTokenTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="emoi-cinema-token-")
        self.addCleanup(self.temp.cleanup)
        self.owner_secret = "cinema-test-owner-secret"
        self.db_path = str(Path(self.temp.name) / "relay.sqlite")
        self.secret_patch = patch.object(relay, "SECRET", self.owner_secret)
        self.db_patch = patch.object(relay, "DB_PATH", self.db_path)
        self.secret_patch.start()
        self.db_patch.start()
        self.addCleanup(self.secret_patch.stop)
        self.addCleanup(self.db_patch.stop)
        self.client = TestClient(relay.app)
        self.addCleanup(self.client.close)
        self.owner_headers = {"Authorization": "Bearer " + self.owner_secret}

    def issue(self, scopes=("cinema:read", "cinema:write"), **extra):
        response = self.client.post(
            "/emoi/cinema/access-tokens",
            headers=self.owner_headers,
            json={"label": "同帧", "scopes": list(scopes), "ttl_seconds": 3600, **extra},
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_owner_can_issue_list_and_revoke_scoped_token(self):
        issued = self.issue()
        self.assertTrue(issued["token"])
        self.assertEqual(set(issued["scopes"]), {"cinema:read", "cinema:write"})

        listed = self.client.get("/emoi/cinema/access-tokens", headers=self.owner_headers)
        self.assertEqual(listed.status_code, 200, listed.text)
        self.assertEqual(listed.json()["tokens"][0]["id"], issued["id"])
        self.assertNotIn(issued["token"], json.dumps(listed.json()))

        revoked = self.client.delete(
            "/emoi/cinema/access-tokens/" + issued["id"], headers=self.owner_headers
        )
        self.assertEqual(revoked.status_code, 200, revoked.text)
        self.assertTrue(revoked.json()["revoked"])

        denied = self.client.get(
            "/emoi/cinema/api/health",
            headers={"Authorization": "Bearer " + issued["token"]},
        )
        self.assertEqual(denied.status_code, 401)

    def test_scopes_gate_reads_and_writes_and_delete_stays_owner_only(self):
        read_only = self.issue(("cinema:read",))
        write_only = self.issue(("cinema:write",))
        read_headers = {"Authorization": "Bearer " + read_only["token"]}
        write_headers = {"Authorization": "Bearer " + write_only["token"]}

        denied_write = self.client.post(
            "/emoi/cinema/api/rooms/open", headers=read_headers, json={}
        )
        self.assertEqual(denied_write.status_code, 403)

        denied_read = self.client.get("/emoi/cinema/api/health", headers=write_headers)
        self.assertEqual(denied_read.status_code, 403)

        room_id = "12345678-1234-4234-8234-123456789abc"
        denied_delete = self.client.delete(
            "/emoi/cinema/api/rooms/" + room_id, headers=write_headers
        )
        self.assertEqual(denied_delete.status_code, 403)

    def test_scoped_token_can_read_and_write_shared_notebook(self):
        issued = self.issue()
        headers = {"Authorization": "Bearer " + issued["token"]}
        room_id = "12345678-1234-4234-8234-123456789abc"
        with patch("backend.emoi_cinema.httpx.AsyncClient", FakeCinemaClient):
            read = self.client.get(
                f"/emoi/cinema/api/rooms/{room_id}/notebook", headers=headers
            )
            self.assertEqual(read.status_code, 200, read.text)
            self.assertEqual(read.json()["path"], f"/api/rooms/{room_id}/notebook")

            write = self.client.post(
                f"/emoi/cinema/api/rooms/{room_id}/notebook",
                headers=headers,
                json={"action": "write", "text": "共同手记"},
            )
            self.assertEqual(write.status_code, 200, write.text)
            self.assertEqual(write.json()["body"]["text"], "共同手记")

    def test_scoped_token_cannot_reach_unapproved_library_routes(self):
        issued = self.issue()
        response = self.client.get(
            "/emoi/cinema/api/library",
            headers={"Authorization": "Bearer " + issued["token"]},
        )
        self.assertEqual(response.status_code, 404)

    def test_cross_origin_preflight_allows_the_private_sameframe_site(self):
        response = self.client.options(
            "/emoi/cinema/api/health",
            headers={
                "Origin": "https://xlc-cinema-web.uzhem20.chatgpt.site",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(
            response.headers.get("access-control-allow-origin"),
            "https://xlc-cinema-web.uzhem20.chatgpt.site",
        )


if __name__ == "__main__":
    unittest.main()
