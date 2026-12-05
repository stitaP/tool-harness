# SPEC.md - Oat and Ember Bakes Project

## Overview
This project implements a bakes app with MCP (Model Context Protocol) tool calls for the Pixel 4a lab.

## C3: Bakes app tools over MCP

### Acceptance Criteria
1. The system must expose tool definitions for the bakes app
2. Tool calls must be able to interact with the console server
3. The RefundDesk class must be accessible via MCP tool calls
4. Tool schemas must validate input parameters correctly

### Test Cases
1. Given a valid refund request, when the tool is called, then it returns a RefundRequest object
2. Given an invalid order_id, when the capture tool is called, then it returns errors
3. Given an approved refund, when the execute tool is called, then it processes the refund

## Key Files
- `/apps/console/server.mjs` - Console server with tool handlers
- `/services/orders/src/refund-intake.ts` - RefundDesk class for refund processing