# Security policy

## Supported versions

Droply is pre-1.0. Security fixes are made on the `main` branch and released as new patch versions.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private vulnerability reporting
("Report a vulnerability" on the repository's **Security** tab) and include:

- what is affected (signaling server, transfer engine, web app, deployment files);
- steps to reproduce or a proof of concept;
- the impact you expect (e.g. joining a room without approval, reading another room's signaling, executing
  received content, denial of service).

You can expect an acknowledgement within 7 days. Please allow a reasonable time for a fix before public
disclosure; you will be credited unless you prefer otherwise.

## Scope

In scope: room authorization and enumeration, signaling relay authorization, input validation, the transfer
protocol and receiver-side validation, rendering of received content, deployment defaults (CSP, headers,
containers).

Known, documented limitations (see [docs/security.md](docs/security.md#limits-of-the-model)) — such as the lack of
application-layer encryption against a malicious signaling server — are not vulnerabilities by themselves, but
proposals to address them are very welcome.
