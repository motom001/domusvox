# Person accounts: passkey, two factors, roles per home

Until now the **tablet** has been the unit (D61, [Tablets](16-tablets.md)): a device is paired, gets a key, a role and a start. That fits a tablet on the wall. It does not fit Ben, who sets the house up from his laptop, his phone and the tablet in the kitchen, and who wants to know who changed what. This page adds **persons**: people who sign in on their own device. It borrows from Ablago (motom001/dms), which already has passwords, TOTP, recovery codes and passkeys (#683, D73).

Guiding question: Ben creates an account for himself and for Pia in two minutes, signs in with his fingerprint, and Mara on the hallway tablet notices nothing.

## Tablets and persons side by side

| | Tablet (D61) | Person (this page) |
| --- | --- | --- |
| Who | a device on the wall, shared by everyone | one person, on their own laptop or phone |
| Joins by | QR code, device key | name and passkey, or name, password and authenticator app |
| Stays | until removed | a session of 30 days, ended by signing out or in the Workbench |
| Roles | view, switch, set up; per home and per zone | the same |

The server treats both the same way: every request has at most one **principal**, a tablet or a person, and that principal has a role. `accessGate()`, `homeFence()` and the zone checks (#500) stay as they are and read only the role, the home and the zones. A browser that is a paired tablet and has a person signed in acts as the person.

The PIN on the wall (#129) stays: Mara switches, Ben unlocks the Workbench with the PIN for a quick change. Signing in as a person on a shared tablet works too and ends after 15 minutes without a touch.

## Signing in

1. **Passkey** (fingerprint, face, device PIN; WebAuthn). User verification is always required, so a passkey counts as two factors on its own. Browsers offer passkeys only over **HTTPS with a name** or on `localhost`; the page says so calmly when it runs on `http://<address>`.
2. **Name and password**, then the **code from an authenticator app** (TOTP, RFC 6238, 6 digits, 30 seconds, one step of clock drift either way). A code is used once.
3. **A recovery code** instead of the TOTP code: 10 codes, each once, shown once, kept only as hashes.

Two factors are **required for the role "set up"**. A person who may set up and signs in with only a password gets "switch" until they add an authenticator app or a passkey; the account page leads them there. For view and switch the second factor is optional and recommended.

## Creating persons

DomusVox has no mail server and knows nobody's address, so nobody types a password for someone else:

1. In the Workbench, **People → Add a person**: name, role, home (or every home, only for "set up") and optionally zones, like a tablet.
2. DomusVox shows a **setup link** with a QR code that works once and for 24 hours.
3. The person opens it on their own device and chooses a passkey or a password (with TOTP if they may set up).

**Reset access** in the Workbench removes password, TOTP, recovery codes and passkeys and shows a new setup link. The last person who may set up cannot be removed or demoted while others exist.

**The first account:** while no tablet is paired and no person exists, the server is open as before (D61), and the Workbench offers "Create the first account". From then on it denies unknown browsers. A lost last setup account is handled like a lost setup tablet: the **setup code** in the server log pairs a device that may set up, and that device resets the account.

## What the server keeps

All in the data folder, under `persons/`, sealed with the server's key (#582):

| What | How |
| --- | --- |
| Name, role, home, zones, created, last sign-in | plain fields |
| Password | scrypt hash with its parameters (N = 2^15, r = 8, p = 1), never the password |
| TOTP secret | sealed with the rest; needed to check codes |
| Recovery codes | SHA-256 hashes only |
| Passkeys | public key, credential id, counter, RP id, name; never a private key |
| Sessions | SHA-256 hash of the session token, created, last seen, device line |
| Setup links | SHA-256 hash, expiry |

The session token travels as `HttpOnly`, `SameSite=Strict` cookie (`Secure` over HTTPS), like the tablet key. Signing out and removing a person end their sessions at once.

## Interface

```text
GET    /api/me                         { open, role, tablet?, person? }
POST   /api/auth/login                 { name, password } → { next: "totp" } or a session
POST   /api/auth/second                { code } or { recovery }
POST   /api/auth/passkey/options       → challenge for signing in
POST   /api/auth/passkey               { credential } → a session
POST   /api/auth/logout
POST   /api/auth/setup                 { link, password? } redeems a setup link
GET    /api/auth/account               the signed-in person, factors, sessions
PUT    /api/auth/account/password      { current, password }
POST   /api/auth/account/totp          → { secret, uri } to scan
POST   /api/auth/account/totp/confirm  { code } → { recoveryCodes }
DELETE /api/auth/account/totp
POST   /api/auth/account/recovery      → new { recoveryCodes }
POST   /api/auth/account/passkeys/options, POST /api/auth/account/passkeys, DELETE …/<id>
GET    /api/persons                    (set up) the persons of this home
POST   /api/persons                    (set up) { name, role, home?, scope? } → { person, link }
PATCH  /api/persons/<id>               (set up) { name?, role?, home?, scope? }
POST   /api/persons/<id>/reset         (set up) → { link }
DELETE /api/persons/<id>               (set up)
```

`/api/auth/*` needs no role (it is how one gets one); the routes check the session themselves.

## Threat model

| Threat | Answer |
| --- | --- |
| Guessing passwords | at least 10 characters; 5 wrong tries per name and address lock for 15 minutes, 20 per address over all names; scrypt makes each try slow; the answer does not say whether the name exists |
| Stolen password | a person who may set up needs a second factor; without it they can switch at most |
| Phishing | passkeys are bound to DomusVox's address (RP id) and cannot be used elsewhere |
| A copy of the data folder | only hashes and public keys, the rest sealed with a key that is not in the folder (#582) |
| Stolen session cookie | `HttpOnly`, `SameSite=Strict`; 30 days at most, 15 minutes idle on a shared tablet; ends on sign-out and on removal |
| Replay of a TOTP code | each code works once per person |
| Copied passkey | a counter that does not grow is refused |
| Forged requests from another page | `sameOrigin()` on every change, as for tablets |
| A person sees another home | the same `homeFence()` and zone checks as for tablets |
| Lost last setup account | setup code in the server log; whoever reads the NAS's log owns the server anyway |

## Not now

Sign-in through another provider (OpenID Connect, as Ablago has), mail for invitations and resets, guest access with expiry (G1), child permissions (L1). They build on persons and come later.
