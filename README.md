# LoadTester GitHub Action

Run load tests against your apps from GitHub Actions with
[**LoadTester**](https://loadtester.org), the hosted HTTP and API load testing
service. One Action, every API feature: kick off a test, poll it to
completion, pull the report, fail the build on threshold breach, and publish
results to the run summary. Nothing to deploy: tests run on LoadTester's
cloud against domains you have verified.

[![Load tested with LoadTester](https://img.shields.io/badge/load%20tested%20with-LoadTester-238636)](https://loadtester.org)

```yaml
- uses: loadtesterorg/loadtester@v1
  with:
    api-token:  ${{ secrets.LOADTESTER_TOKEN }}
    project-id: ${{ vars.LOADTESTER_PROJECT }}
    target-url: https://staging.example.com/api/search
    vus:        50
    duration:   120
    fail-on-p95-ms:     800
    fail-on-error-rate: 1
```

---

## What you get

This Action gives you:

- A single `api-token` input (automatically masked in logs)
- **Automatic polling** until the test completes — no sleep loops
- **Threshold gating** on p95 / error rate / min RPS
- **Inline PR annotations** on failure (`::error::` workflow commands)
- A **GitHub step summary** with a results table
- Rich **outputs** (`test-id`, `p95`, `error-rate`, `total-reqs`, `rps`, …) for downstream steps
- **All API features**, not just running tests — projects, schedules, verification, exports, annotations, sharing

---

## Setup

### 1. Create an API token

In the LoadTester dashboard: **Settings → API Tokens → New token**. Copy the
`wst_...` value.

### 2. Add it as a repo secret

`Settings → Secrets and variables → Actions → New repository secret`

| Name                 | Value                 |
|----------------------|-----------------------|
| `LOADTESTER_TOKEN`   | your `wst_...` token  |

### 3. (Optional) store your project ID as a variable

`Settings → Secrets and variables → Actions → Variables`

| Name                    | Value                         |
|-------------------------|-------------------------------|
| `LOADTESTER_PROJECT`    | your project UUID             |

---

## Actions

All features are exposed through a single `action` input.

| Action              | What it does                                                       |
|---------------------|--------------------------------------------------------------------|
| `run` *(default)*   | Create a test, wait until it finishes, assert thresholds.          |
| `start`             | Create a test and return immediately.                              |
| `wait`              | Poll an existing `test-id` until it completes.                     |
| `abort`             | Abort a running test.                                              |
| `retry`             | Re-queue a failed or aborted test.                                 |
| `report`            | Fetch the report for a finished test (no new run).                 |
| `export`            | Download raw metrics as CSV or JSON.                               |
| `regression`        | Fetch regression baseline data for a test.                         |
| `list-tests`        | List recent tests (JSON in `report-json`).                         |
| `create-project`    | Create a project.                                                  |
| `list-projects`     | List your projects.                                                |
| `verify-domain`     | Trigger a DNS/HTTP ownership check on a project.                   |
| `verify-status`     | Read the current verification state (no check triggered).          |
| `annotate`          | Attach an annotation (deploy marker, incident, note) to a test.    |
| `list-annotations`  | List annotations on a test.                                        |
| `schedule-create`   | Create a recurring schedule for a test.                            |
| `schedule-run`      | Trigger a schedule immediately.                                    |
| `schedule-list`     | List your schedules.                                               |
| `schedule-delete`   | Delete a schedule.                                                 |
| `share-create`      | Publish a public share link for a test report.                     |
| `share-delete`      | Revoke a public share link.                                        |
| `whoami`            | Print the authenticated user (useful for token smoke-tests).       |

---

## Inputs

### Global

| Input        | Required | Default                            | Description                                                      |
|--------------|----------|------------------------------------|------------------------------------------------------------------|
| `action`     | ✅       | `run`                              | Which operation to perform (see the table above).                |
| `api-token`  | ✅       | —                                  | LoadTester API token (`wst_...`). Automatically masked in logs.  |
| `api-url`    |          | `https://app.loadtester.org`       | LoadTester base URL (omit trailing `/api`). Leave unset.         |

### Test configuration (`run`, `start`)

| Input                | Required | Default                                  | Notes                                                     |
|----------------------|----------|------------------------------------------|-----------------------------------------------------------|
| `project-id`         | ✅       | —                                        | UUID of an existing, verified project.                    |
| `target-url`         | ✅       | —                                        | Must resolve to a domain verified by the project.         |
| `name`               |          | `${WORKFLOW} #${RUN_NUMBER}`             | Human-readable test name.                                 |
| `method`             |          | `GET`                                    | `GET` \| `POST` \| `PUT` \| `PATCH` \| `DELETE`.          |
| `headers`            |          | `{}`                                     | JSON object of request headers.                           |
| `body`               |          |                                          | Request body (string).                                    |
| `user-agent`         |          |                                          | Custom User-Agent.                                        |
| `mode`               |          | `vus`                                    | `vus` or `rps`.                                           |
| `vus`                |          | `10`                                     | Virtual users (when `mode=vus`).                          |
| `rps`                |          |                                          | Target RPS (when `mode=rps`).                             |
| `duration`           |          | `30`                                     | Seconds (max `3600`).                                     |
| `ramp-up`            |          | `0`                                      | Ramp-up seconds (`0`–`300`).                              |
| `failure-threshold`  |          |                                          | % error rate at which the worker aborts mid-test.         |
| `p95-threshold`      |          |                                          | ms at which the worker aborts mid-test.                   |
| `steps`              |          |                                          | JSON array of multi-step scenario — see below.            |
| `assertions`         |          |                                          | JSON array of response assertions — see below.            |
| `parent-test-id`     |          |                                          | Attach this as a parallel scenario under an existing test.|

### Gating (`run`)

| Input                 | Default          | Description                                                         |
|-----------------------|------------------|---------------------------------------------------------------------|
| `fail-on-p95-ms`      |                  | Fail if final p95 exceeds this value.                               |
| `fail-on-error-rate`  |                  | Fail if final error rate (%) exceeds this value.                    |
| `fail-on-min-rps`     |                  | Fail if achieved RPS is below this value.                           |
| `fail-on-status`      | `failed,aborted` | Comma-separated statuses that fail the job.                         |
| `annotate-on-failure` | `true`           | Emit `::error::` annotations on breach.                             |
| `summary`             | `true`           | Write a GitHub step summary with the results table.                 |

### Polling

| Input           | Default          | Description                                                         |
|-----------------|------------------|---------------------------------------------------------------------|
| `poll-interval` | `5`              | Seconds between status polls.                                       |
| `timeout`       | `0` (auto)       | Max seconds to wait. `0` = `duration + ramp-up + 120`.              |

### Reports & exports

| Input           | Default                   | Description                                                |
|-----------------|---------------------------|------------------------------------------------------------|
| `test-id`       |                           | Required for `wait`, `abort`, `retry`, `report`, `export`, `regression`, `annotate`, `share-*`. |
| `export-format` | `csv`                     | `csv` or `json` (action: `export`).                        |
| `export-path`   | `loadtest-metrics.csv`    | Where to write the metrics file.                           |
| `report-path`   | *(empty — don't write)*   | If set, full JSON report is written to this path.          |

### Project & verification

| Input           | Used by                              | Description                                |
|-----------------|--------------------------------------|--------------------------------------------|
| `domain`        | `create-project`                     | Domain to register (`example.com`).        |
| `verify-method` | `create-project`, `verify-domain`    | `dns` or `http`.                           |

### Schedules

| Input              | Used by            | Description                                        |
|--------------------|--------------------|----------------------------------------------------|
| `schedule-id`      | `schedule-run`, `schedule-delete` | Schedule UUID.                        |
| `cron`             | `schedule-create`  | Cron expression (`0 9 * * *`).                     |
| `timezone`         | `schedule-create`  | Timezone (default `UTC`).                          |
| `schedule-config`  | `schedule-create`  | JSON object with the test config to run each tick. |

### Annotations

| Input              | Used by                        | Description                                |
|--------------------|--------------------------------|--------------------------------------------|
| `annotation-text`  | `annotate`                     | The annotation body.                       |
| `annotation-type`  | `annotate`                     | `info` \| `deploy` \| `incident` \| `note` |

---

## Outputs

Every action sets whichever outputs are relevant.

| Output           | When                           | Description                                     |
|------------------|--------------------------------|-------------------------------------------------|
| `test-id`        | any test-scoped action         | Test UUID.                                      |
| `status`         | `run`, `wait`, `report`, …     | Final status (`completed`, `aborted`, …).       |
| `p95`            | `run`, `report`                | Final p95 latency in ms.                        |
| `latency`        | `run`, `report`                | Average latency in ms.                          |
| `error-rate`     | `run`, `report`                | Final error rate (%).                           |
| `total-reqs`     | `run`, `report`                | Total requests.                                 |
| `rps`            | `run`, `report`                | Achieved average RPS.                           |
| `data-sent`      | `run`, `report`                | Bytes sent.                                     |
| `data-received`  | `run`, `report`                | Bytes received.                                 |
| `report-url`     | `share-create`                 | Public share URL.                               |
| `report-json`    | list/read actions              | Single-line JSON payload.                       |
| `project-id`     | `create-project`               | New project UUID.                               |
| `schedule-id`    | `schedule-create`              | New schedule UUID.                              |

---

## Examples

### Baseline load test on every PR

```yaml
name: Load test
on: pull_request

jobs:
  loadtest:
    runs-on: ubuntu-latest
    steps:
      - uses: loadtesterorg/loadtester@v1
        with:
          api-token:  ${{ secrets.LOADTESTER_TOKEN }}
          project-id: ${{ vars.LOADTESTER_PROJECT }}
          target-url: https://staging.example.com/
          vus:        50
          duration:   60
          ramp-up:    10
          fail-on-p95-ms:     500
          fail-on-error-rate: 1
```

### Multi-step scenario

```yaml
- uses: loadtesterorg/loadtester@v1
  with:
    api-token:  ${{ secrets.LOADTESTER_TOKEN }}
    project-id: ${{ vars.LOADTESTER_PROJECT }}
    target-url: https://staging.example.com/
    vus:        100
    duration:   120
    steps: |
      [
        { "name": "login",   "url": "https://staging.example.com/api/login",
          "method": "POST", "body": "{\"u\":\"demo\",\"p\":\"demo\"}",
          "headers": { "Content-Type": "application/json" } },
        { "name": "search",  "url": "https://staging.example.com/api/search?q=shoes", "delay": 500 },
        { "name": "checkout","url": "https://staging.example.com/api/cart",
          "method": "POST", "body": "{\"sku\":\"abc\"}",
          "headers": { "Content-Type": "application/json" } }
      ]
    assertions: |
      [
        { "type": "status", "value": "200" },
        { "type": "response_time_ms", "value": "1500" },
        { "type": "body_contains", "value": "\"ok\":true", "step_idx": 0 }
      ]
    fail-on-p95-ms: 1500
```

### Async pattern — start now, report later

```yaml
jobs:
  kickoff:
    runs-on: ubuntu-latest
    outputs:
      test-id: ${{ steps.start.outputs.test-id }}
    steps:
      - id: start
        uses: loadtesterorg/loadtester@v1
        with:
          action:     start
          api-token:  ${{ secrets.LOADTESTER_TOKEN }}
          project-id: ${{ vars.LOADTESTER_PROJECT }}
          target-url: https://staging.example.com/
          duration:   600

  report:
    needs: kickoff
    runs-on: ubuntu-latest
    steps:
      - uses: loadtesterorg/loadtester@v1
        with:
          action:    wait
          api-token: ${{ secrets.LOADTESTER_TOKEN }}
          test-id:   ${{ needs.kickoff.outputs.test-id }}
      - uses: loadtesterorg/loadtester@v1
        with:
          action:      report
          api-token:   ${{ secrets.LOADTESTER_TOKEN }}
          test-id:     ${{ needs.kickoff.outputs.test-id }}
          report-path: loadtest-report.json
      - uses: actions/upload-artifact@v4
        with:
          name: loadtest-report
          path: loadtest-report.json
```

### Export raw metrics as an artifact

```yaml
- id: loadtest
  uses: loadtesterorg/loadtester@v1
  with:
    api-token:  ${{ secrets.LOADTESTER_TOKEN }}
    project-id: ${{ vars.LOADTESTER_PROJECT }}
    target-url: https://staging.example.com/
- uses: loadtesterorg/loadtester@v1
  with:
    action:        export
    api-token:     ${{ secrets.LOADTESTER_TOKEN }}
    test-id:       ${{ steps.loadtest.outputs.test-id }}
    export-format: csv
    export-path:   metrics.csv
- uses: actions/upload-artifact@v4
  with:
    name: loadtest-metrics
    path: metrics.csv
```

### Mark a deploy so it shows up on the test chart

```yaml
- id: loadtest
  uses: loadtesterorg/loadtester@v1
  with:
    action:     start
    api-token:  ${{ secrets.LOADTESTER_TOKEN }}
    project-id: ${{ vars.LOADTESTER_PROJECT }}
    target-url: https://staging.example.com/
    duration:   600

- name: Deploy
  run: ./deploy.sh

- uses: loadtesterorg/loadtester@v1
  with:
    action:          annotate
    api-token:       ${{ secrets.LOADTESTER_TOKEN }}
    test-id:         ${{ steps.loadtest.outputs.test-id }}
    annotation-type: deploy
    annotation-text: "Deployed ${{ github.sha }} from ${{ github.ref_name }}"
```

### Provision a project and verify the domain

```yaml
- id: project
  uses: loadtesterorg/loadtester@v1
  with:
    action:        create-project
    api-token:     ${{ secrets.LOADTESTER_TOKEN }}
    name:          my-service
    domain:        staging.example.com
    verify-method: http

- name: Place verification file
  run: |
    echo "${{ fromJson(steps.project.outputs.report-json).verification_token }}" \
      > public/.well-known/loadtester-verify.txt

- name: Deploy
  run: ./deploy.sh

- uses: loadtesterorg/loadtester@v1
  with:
    action:     verify-domain
    api-token:  ${{ secrets.LOADTESTER_TOKEN }}
    project-id: ${{ steps.project.outputs.project-id }}
```

### Publish a public report link and post it to the PR

```yaml
- id: loadtest
  uses: loadtesterorg/loadtester@v1
  with:
    api-token:  ${{ secrets.LOADTESTER_TOKEN }}
    project-id: ${{ vars.LOADTESTER_PROJECT }}
    target-url: https://staging.example.com/

- id: share
  uses: loadtesterorg/loadtester@v1
  with:
    action:    share-create
    api-token: ${{ secrets.LOADTESTER_TOKEN }}
    test-id:   ${{ steps.loadtest.outputs.test-id }}

- uses: actions/github-script@v7
  with:
    script: |
      github.rest.issues.createComment({
        issue_number: context.issue.number,
        owner:  context.repo.owner,
        repo:   context.repo.repo,
        body:   `📊 Load test report: ${{ steps.share.outputs.report-url }}`
      })
```

---

## Threshold failure behavior

When `action: run`, the job fails if **any** of these are true:

- Final `p95` > `fail-on-p95-ms`
- Final error rate > `fail-on-error-rate`
- Achieved RPS < `fail-on-min-rps`
- Test finished with a status listed in `fail-on-status` (default `failed,aborted`)

Every breach emits a `::error::` annotation (toggleable with
`annotate-on-failure: false`) and appears in the step summary under **Threshold
breaches**.

---

---

## Development & releasing

```bash
cd github-ci
node --check src/index.js          # syntax check
node --check src/client.js
```

The Action is pure JavaScript with zero runtime deps, so there is nothing to
bundle. To publish:

```bash
# From a fresh public GitHub repo called "loadtester" (loadtesterorg):
git init
git add action.yml src/ README.md examples/ .gitignore package.json
git commit -m "Initial release"
git branch -M main
git remote add origin git@github.com:loadtesterorg/loadtester.git
git push -u origin main

git tag -a v1.0.0 -m "v1.0.0"
git tag    v1
git push --tags
```

When you ship a patch, move the floating `v1` tag:

```bash
git tag -f v1
git push -f origin v1
```

On the GitHub release page, tick **Publish this Action to the GitHub
Marketplace** — `action.yml` already has the required `name`, `description`,
and `branding` fields.

---

## Plans

The API and this Action need an API token, available on the Starter ($19/month)
and Pro ($49/month, 7-day free trial) plans. See [pricing](https://loadtester.org/#pricing).

---

## License

MIT.
