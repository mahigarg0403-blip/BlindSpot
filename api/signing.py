"""Ed25519 check. Swap for D's crypto_utils.verify once it exists."""
import base64
import json

from nacl.signing import VerifyKey


def canonical(body: dict) -> bytes:
    """Sorted keys, no whitespace, signature removed."""
    unsigned = {k: v for k, v in body.items() if k != "signature"}
    return json.dumps(unsigned, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def verify(body: dict) -> bool:
    try:
        key = VerifyKey(base64.b64decode(body["device_pubkey"]))
        key.verify(canonical(body), base64.b64decode(body["signature"]))
        return True
    except Exception:
        return False
