# eTMF Exchange Mechanism Standard (eTMF-EMS) — reference copies

Used by Part 14h (MIG-09) to build and validate TMF exchange packages.

| File | Source | Retrieved |
|---|---|---|
| TmfReferenceModelExchange.xsd | https://github.com/TmfRef/exchange-framework (branch `develop`) | 2026-10-05 |
| example.xml | same repository | 2026-10-05 |

Specification text: eTMF-EMS Specification v1.0.1 (https://tmfrefmodel.com/resources). Current version: v1.0.2 (release
22.1, effective 2022-01-21, a minor release). Its schema change (exchange-framework commit of 2022-01-07) lets
`TMFRMVERSION` take a three-part Reference Model version such as `3.3.1`; the XSD copy here contains it. The v1.0.2
specification PDF is not on the public resources page (request it from the TMF Reference Model team if a client asks).

Conformance (checked 2026-10-12): exports write `TMFRMVERSION="3.3.1"` and every generated `exchange.xml` is validated
against this XSD with xmllint in `tests/integration/tmf-exchange.test.ts` (5/5); imports accept both `3.3` and `3.3.1`.

Notes on how TMF360 applies it:
- `INTEGRITY` uses the Subresource Integrity form `sha256-<base64>` (spec 5.3.3). The XSD has no
  `CHKSUMSTD` element, so the algorithm is carried in the INTEGRITY prefix. On import, `sha256/384/512`
  with base64 or hex digests are accepted.
- The XSD requires `AUDITEVENT` (the spec text marks it optional); exports always include it.
- Dates are `DD-MON-YYYY`; timestamps are UTC ISO 8601 with `+00:00`.
- Integration tests validate generated `exchange.xml` against this XSD.
