import { defineTool } from "../core/tool";

export default defineTool({
  id: "cert",
  name: "Certificate inspector",
  group: "crypto",
  title: "X.509 certificate decoder: PEM, DER, chains, CSRs and keys",
  description: "Decode X.509 certificates, chains, CSRs and keys in PEM or DER: subject, SANs, days left, key usage, fingerprints and the raw ASN.1 tree.",
  blurb: "Certificates, chains, CSRs and keys, with days left and fingerprints",
  aliases: ["certificate decoder", "ssl certificate checker", "x509", "pem decoder", "csr decoder", "openssl x509 -text", "certificate chain", "san", "fingerprint", "asn.1", "der", "tls certificate"],
  kind: "bench",
  modes: [{ id: "inspect", label: "Inspect", op: "cert.inspect" }],
  options: [],
  sample: `-----BEGIN CERTIFICATE-----
MIICLzCCAdagAwIBAgIJANtI5n4R5wwmMAoGCCqGSM49BAMCMEUxCzAJBgNVBAYT
AkdCMRYwFAYDVQQKDA1Db2xsZXQgU2FtcGxlMR4wHAYDVQQDDBVDb2xsZXQgU2Ft
cGxlIFJvb3QgQ0EwHhcNMjYxMjIxMjAyOTEwWhcNMzUwMzA5MjAyOTEwWjA+MQsw
CQYDVQQGEwJHQjEWMBQGA1UECgwNQ29sbGV0IFNhbXBsZTEXMBUGA1UEAwwOY29s
bGV0LmV4YW1wbGUwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQTISgsy8FG7wuJ
xQL6Icf4UbjAFlvyGUu2zYQa1w4h2AC9jx03Op3mtbDs877h0kXS6IJJ+wfjGpPd
ZrNATBbQo4G1MIGyMDMGA1UdEQQsMCqCDmNvbGxldC5leGFtcGxlghJ3d3cuY29s
bGV0LmV4YW1wbGWHBMAAAgowDgYDVR0PAQH/BAQDAgeAMB0GA1UdJQQWMBQGCCsG
AQUFBwMBBggrBgEFBQcDAjAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFGXy2z9q
/yFJ4UBuc6RXpDn6c61zMB0GA1UdDgQWBBR9zFo7ia4UCzo9rCzmWzfey7AUNzAK
BggqhkjOPQQDAgNHADBEAiAxjMZDeoV/H3IyAKYaODGfY10Q6hzrXmFqwKJFfIfj
WgIgWF9AXZEK1SmXHm8sa6CHtz7wZKLsTAbhZkg3vU1RAeM=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIIBxjCCAWygAwIBAgIJAP3gVXFpUE2OMAoGCCqGSM49BAMCMEUxCzAJBgNVBAYT
AkdCMRYwFAYDVQQKDA1Db2xsZXQgU2FtcGxlMR4wHAYDVQQDDBVDb2xsZXQgU2Ft
cGxlIFJvb3QgQ0EwHhcNMjYxMjIxMjAyOTEwWhcNMzYxMjE4MjAyOTEwWjBFMQsw
CQYDVQQGEwJHQjEWMBQGA1UECgwNQ29sbGV0IFNhbXBsZTEeMBwGA1UEAwwVQ29s
bGV0IFNhbXBsZSBSb290IENBMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEIAac
0Jl1eA2Ln3Tad1DWv4gUcM1gpNepPjID3ixmF5wShjQuJinTBCrijh8OP32q7sWi
ZAMnaEnVXk80vWJTZ6NFMEMwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNVHQ8BAf8E
BAMCAQYwHQYDVR0OBBYEFGXy2z9q/yFJ4UBuc6RXpDn6c61zMAoGCCqGSM49BAMC
A0gAMEUCIBQUFz0BXeADdjH7CCvpA+yibOCnlb245hbMlggl3iI0AiEA0xU3gTrT
nvw/uPgUlQ/sq0tKubrP1VH6U3HWI8fEEKM=
-----END CERTIFICATE-----
`,
  check: "Certificate 1: collet.example",
  accept: ".pem,.crt,.cer,.der,.csr,.key,.pub,application/x-x509-ca-cert,application/pkix-cert,text/plain",
  related: ["jwk", "keys", "hash", "jwt"],
  prose: `Paste a certificate in PEM form, a whole chain, a certificate signing request or a key, or open a \`.crt\`, \`.cer\`, \`.der\` or \`.pem\` file. Binary DER and Base64 without the \`BEGIN\` line are read too.

## What it shows

For each certificate: subject and issuer, the subject alternative names (the host names and addresses it covers), the validity dates with the days left, the serial number, the signature algorithm, the public key's type and size, key usage, extended key usage, basic constraints, the subject and authority key IDs, and SHA-256 and SHA-1 fingerprints in the colon-separated form that \`openssl x509 -fingerprint\` prints. The SPKI pin is the Base64 SHA-256 of the public key, the value certificate pinning uses.

Signing requests show their subject, names and key, and whether their self-signature checks out. Keys are named by type and size; a private key gets a reminder that it is a secret.

**Raw ASN.1** opens the structure byte by byte, with known object identifiers named. Each certificate in a chain has **Copy PEM**, for pulling one certificate out of a bundle.

## Chains

When you paste several certificates, the page checks each pair in order: does certificate 1's issuer name match certificate 2's subject, and do the key IDs agree? That finds a chain in the wrong order or with a missing intermediate. It is a comparison of names, not a validation: the page does not check signatures across the chain, revocation, name constraints or whether any root is trusted. Use \`openssl verify\` or your TLS client for that.

The badge counts days from this device's clock. Everything is parsed in a worker in this tab with @peculiar/x509 and a small DER reader.`,
});
