# US0155: Bridge Services Pack

Four bridge services configured from a single file, for Oat & Ember Bakes.

## Bridge services

1. **Order to sales order**: shop (Medusa) order paid -> ERPNext sales order created.
2. **Purchase order to pickup job**: ERPNext purchase order created -> route planner pickup job created.
3. **Delivery trip to route**: ERPNext delivery trip created -> route planner route optimized.
4. **Vehicle position to delivery status**: Traccar device position update -> ERPNext delivery status updated.

## Configuration

Single configuration file: `harness/packs/bridges/config.yaml`.

## Checks

Run:

```bash
python3 harness/tools/bridges/check_config.py
```

Must exit 0 for the bridge config to be valid.

## Owner inputs needed (TODO_OWNER)

- Bridge configuration file contents.
- ERPNext site URL and API key details.
- Medusa store URL and API key details.
- Traccar server URL and credentials.
- Route plan identifiers.
- Event names and mapping decisions.
