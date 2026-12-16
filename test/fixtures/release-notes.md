---
title: Claude Platform release notes
---

The Claude Platform release notes list changes to the Claude API, the client SDKs, and the Claude Console, newest first.

### December 9, 2026

* We’ve launched [async tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/async-tools) on the Messages API. Your application can now answer a slow tool call right away. To check a model, read the [Models API](https://platform.claude.com/docs/en/api/models/list).
* We’ve added permission policies to custom tools in Claude Managed Agents. Use `auto` or `always_ask`. [Update `ant`](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart) first. See [Custom tools](https://platform.claude.com/docs/en/managed-agents/permission-policies#custom-tools).

### December 3, 2026

* We’ve launched the Terraform provider in beta, so you can manage Claude Platform resources as code.
* A Compliance Access Key with the `read:compliance_org_data` scope can now read your organization’s connectors.

### November 30, 2026

* We’ve retired the Claude Sonnet 4.5 model (`claude-sonnet-4-5-20250929`). Requests to it return an error.
