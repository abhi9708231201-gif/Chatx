// Transparent cryptographic identity & verification utilities using Web Crypto API (ECDH P-256 + SHA-256)

export interface SessionKeyPair {
  publicKeyJwk: string;
  privateKey: CryptoKey;
}

export async function generateSessionKeyPair(): Promise<SessionKeyPair | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
  try {
    const keyPair = await window.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey', 'deriveBits']
    );
    const jwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);
    return {
      publicKeyJwk: JSON.stringify(jwk),
      privateKey: keyPair.privateKey,
    };
  } catch {
    return null;
  }
}

export async function computeSafetyFingerprint(
  localPublicKeyJwk: string | null,
  peerPublicKeyJwk: string | null,
  localId: string,
  peerId: string
): Promise<string> {
  if (!localPublicKeyJwk || !peerPublicKeyJwk || !window.crypto?.subtle) {
    return 'Session pending peer key exchange';
  }
  const ordered = localId < peerId ? `${localPublicKeyJwk}|${peerPublicKeyJwk}` : `${peerPublicKeyJwk}|${localPublicKeyJwk}`;
  const data = new TextEncoder().encode(ordered);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return hex.match(/.{1,4}/g)?.join(' ') ?? hex;
}
