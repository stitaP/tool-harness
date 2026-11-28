# Quality Standards — No-Feature-Regression Guardrails

Epic: MF015 Harness tool and business build setup
Card: US0159 — Add no-feature-regression guardrails

## Purpose

The build must not go easy on any feature. Cross-cutting guardrails and
review checks enforce the MVP quality bar across dashboards and workflows,
including chatbot-triggered workflows.

Automated check: `scripts/check_feature_rigor.py`

## Minimum standards per feature type

### Marketing website

- Every section needs detailed requirements: copy, sources, and creative direction.

### Shop front

- Detailed requirements for products, flavours, prices in INR, and shipping options.

### CRM and sales pipeline

- Detailed requirements for leads, retailers, distributors, follow-ups and the sales pipeline.

### Dashboards

- Detailed requirements for each area dashboard.

### Chatbot-triggered workflows

- Detailed requirements for workflows that the chatbot starts or triggers.

## No-feature-regression bar

- The build must not go easy on any feature, including dashboards and workflows the chatbot starts or triggers (e.g. order or refund captured in chat starts the matching CRM/ERP workflow).

## Review checklist

Before approving any feature build:

- [ ] Minimum standards per feature type are met (see above).
- [ ] Chatbot-triggered workflows are covered by a workflow with defined steps.
- [ ] Dashboards exist and are backed by requirements.
- [ ] Guardrail check passes: `python scripts/check_feature_rigor.py`.

## Owner inputs needed (TODO_OWNER — ask on ticket US0159, never invent)

- Approved quality bar checklist.
- Chatbot workflow inventory.

## How to undo

Disable or remove the guardrail checks in `scripts/check_feature_rigor.py` or in this document.
