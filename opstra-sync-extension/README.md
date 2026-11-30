# NetiBharatam Opstra Strategy Capture (diagnostic build)

This is a local-only diagnostic extension. It does **not** publish data, place orders, or send anything to NetiBharatam.

## Install in Chrome
1. Download this folder from the repository (Code -> Download ZIP) and extract it.
2. Open chrome://extensions
3. Enable Developer mode.
4. Choose Load unpacked and select the `opstra-sync-extension` folder.
5. Open or refresh an Opstra page.

## Test
1. Sign in to Opstra normally.
2. Open Portfolio and open a saved strategy, or create/edit a strategy.
3. Save it.
4. Look at the NetiBharatam · Opstra Capture panel at the bottom-right.
5. If data appears, click Copy captured data and share the copied JSON here after checking it contains no personal/account information.

The extension filters common sensitive key names and never transmits captured content. This first build is intentionally diagnostic because the public Opstra user guide documents saving strategies to Portfolio but does not document a public webhook/API for third-party publishing. We need to verify the actual response structure before enabling automatic posting.

## Supported Opstra domains
- opstra.definedgesecurities.com
- opstra.definedge.com
- opstrabeta.definedgesecurities.com
