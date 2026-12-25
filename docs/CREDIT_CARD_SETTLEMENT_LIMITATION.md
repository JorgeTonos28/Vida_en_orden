# Credit card purchases and debt settlement

A credit-card purchase and a later payment of the card balance are separate financial events. The purchase is the expense and can consume its budget when recognized. Settlement reduces cash and the outstanding card liability. It should not consume the purchase budget again.

The current obligation model records budget coverage and payments, but does not fully express a card liability with links to the original expense and its subsequent settlement. A description or matching amount alone is insufficient to establish that an expense was recognized. Review the original transaction and its explicit links before classifying a settlement. Keep an unpaid obligation pending.

A future change should model the liability and settlement relationship explicitly, preserve the original expense and payment dates, support partial payments, and expose separate cash and budget effects in the UI and MCP. Add tests for duplicate recognition, partial settlement, fees and interest, reversals, and reconciliation. Any schema change or historical backfill requires its own review and authorization.
