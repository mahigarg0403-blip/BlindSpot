import base64
import json

from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey


def canonical(message: dict) -> bytes:
    return json.dumps(message, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def verify(message: dict) -> bool:
    """Pass the raw JSON body as a dict. True if the signature matches."""
    try:
        body = {k: v for k, v in message.items() if k != "signature"}
        key = VerifyKey(base64.b64decode(body["device_pubkey"]))
        key.verify(canonical(body), base64.b64decode(message["signature"]))
        return True
    except (KeyError, ValueError, TypeError, BadSignatureError):
        return False
