import io
import pathlib
import runpy
import unittest
from unittest.mock import patch


validate = runpy.run_path(str(pathlib.Path(__file__).with_name("hosted-check.py")))["main"]


class HostedTransportTests(unittest.TestCase):
    def test_rejects_remote_http_before_contacting_either_store(self):
        config = {"source": {"url": "https://source.example"}, "target": {"url": "http://target.example"}}
        with patch("urllib.request.build_opener") as opener, self.assertRaisesRegex(ValueError, "HTTPS"):
            validate(config)
        opener.assert_not_called()

    def test_credential_bearing_requests_use_the_direct_only_opener(self):
        config = {
            "source": {"url": "https://source.example", "site_token": "test-token"},
            "target": {"url": "https://target.example"},
            "password": "fixture",
        }
        response = io.BytesIO(b'{"configured":true}')
        response.status = 200
        response.headers = {}
        with patch("urllib.request.build_opener") as build:
            build.return_value.open.return_value = response
            with self.assertRaisesRegex(RuntimeError, "already configured"):
                validate(config)
        request = build.return_value.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://source.example/api/v1/auth/status")
        self.assertIn("Bearer test-token", dict(request.header_items()).values())
        handler = build.call_args.args[0]
        self.assertIsNone(handler.redirect_request(request, None, 302, "", {}, "https://other.example"))


if __name__ == "__main__":
    unittest.main()
