# Ledgerline (app only)

Invoicing app with no tests and no e2e setup. Needs Node 20+.

    node server.mjs        # http://127.0.0.1:4175

Sign in: owner@ledgerline.app / ledger123
Client pay links: /pay/tok-sent-0003, /pay/tok-overdue-0002, /pay/tok-paid-0001
Test cards: 4242 4242 4242 4242 (ok), 4000 0000 0000 0002 (declined)

To add e2e: npx e2e init
