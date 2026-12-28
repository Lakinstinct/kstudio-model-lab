# Permission and licence notes

Every row in `models/manifest.json` carries a `needs` field: `open`, `non_commercial`,
`gated`, `paid`, `too_heavy` or `runner_pending`. The row says what the model needs, in
the manifest and on screen, and the app refuses to run what it cannot with a measured
reason instead of hiding it.

## 1. Free and open, runnable now

Apache-2.0 or MIT on both code and weights: U2Net, U2Net-p, ISNet, Silueta, MODNet,
BiRefNet (lite and full), YuNet, Real-ESRGAN x4plus, LaMa, MI-GAN, VTracer, PP-OCRv4,
Florence-2. Nothing to ask anyone. Keep the licence file and the credit line with the
code, which the repo does.

## 2. Non-commercial: his own testing only, never shipped

RMBG-1.4 and RMBG-2.0 (BRIA), 4x-UltraSharp (CC BY-NC-SA 4.0). These run in the lab so
he can see the quality bar; they must not appear in KStudio, in a client export or in
anything he is paid for, and UltraSharp's share-alike means an adapted version cannot be
distributed at all.

## 3. Gated: permission needed in writing

BEN2 (PramaLLC) and Surya (Datalab). Drafts to send, one click each.

**BEN2, to PramaLLC (via the repo issue tracker or their contact form):**

> Hello, I run a small photo studio and I am building a desktop app that removes
> backgrounds from passport and ID photos on the customer's own machine. I would like to
> use BEN2 as one of the engines. The model card says MIT; I want to confirm that this
> covers commercial use of the outputs inside a paid desktop application, and whether
> you require attribution or a separate agreement for that. If a commercial licence is
> needed, please send the terms and the price. Thank you.

What MIT would grant if they confirm it: use, modification and redistribution, including
commercially, provided the copyright notice and permission notice travel with the
software. What it would not grant: any warranty, or the right to use their name to
endorse the product.

**Surya, to Datalab:**

> Hello, I would like to use Surya for reading invoices and receipts inside a local
> desktop bookkeeping tool. The weights are OpenRAIL-M with a free-use threshold under
> $5M revenue; my use is well under that, and I would like written confirmation that this
> covers a commercial desktop product, plus the attribution wording you require.

What OpenRAIL-M grants under the threshold: use including commercially, with use-based
restrictions in the licence (no unlawful surveillance, no deceiving people about
AI-generated content) that must be passed on. What it does not grant: use above the
revenue threshold without a paid licence.

## 4. Paid or API-keyed: never called without his word

remove.bg (now inside Canva, API moved to Leonardo) and Photoroom. Both upload the photo,
so they are listed for comparison only, are never called by the app, and need an API key
he owns plus his explicit instruction before any call. Their per-image prices are not
recorded here because they were not verified; check the provider's pricing page before
relying on a number.

## 5. Needs more than this machine has

BiRefNet full at 1024 needs about 9 GB of RAM, so it refuses here with `E-MDL-120` and
the measured free memory. It becomes usable after the 16 GB upgrade. Same class: anything
listed with a GPU requirement.
