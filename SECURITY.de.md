# Sicherheitsrichtlinie

[English](SECURITY.md) · **Deutsch**

Melde Sicherheitsprobleme bitte **vertraulich** über [Private Vulnerability Reporting auf GitHub](https://github.com/motom001/domusvox/security/advisories/new), nicht als öffentliches Issue. Wir antworten innerhalb von 7 Tagen.

**Keine Belohnungen.** Dieses Projekt pflegt eine Person in ihrer Freizeit; es gibt kein Bug-Bounty-Programm. Für Meldungen gibt es kein Geld und keine Sachleistungen. Wer möchte, wird mit Einverständnis in den Release-Notes bzw. im Advisory genannt. Anfragen, die eine Zahlung zur Bedingung machen, beantworten wir nicht.

Hast du versehentlich ein Geheimnis oder personenbezogene Daten eingecheckt, sag es sofort: zuerst das Geheimnis austauschen, das Entfernen aus der Historie kommt danach.

## Unterstützte Versionen

DomusVox ist eine Vorschau vor 1.0. Sicherheitskorrekturen kommen nur in die neueste Version.

## Ein Release prüfen

Jedes npm-Paket, Container-Image und jede Datei an einem GitHub-Release baut GitHub Actions aus dem Release-Tag. Es trägt eine signierte Herkunftsangabe (Build Provenance) und eine Stückliste (SBOM, CycloneDX und SPDX).

```sh
gh attestation verify domusvox-0.1.0.tgz --repo motom001/domusvox
gh attestation verify oci://ghcr.io/motom001/domusvox:0.1.0 --repo motom001/domusvox
npm audit signatures
```

## Automatische Prüfungen

CodeQL, Abhängigkeitsprüfung mit Lizenzprüfung, Dependabot, ein Trivy-Containerscan, OpenSSF Scorecard, Secret Scanning (gitleaks) und eine Prüfung auf personenbezogene Daten laufen bei jedem Pull Request oder wöchentlich. Siehe [Betrieb](docs/concept/08-operations-roadmap.md#security-process).
