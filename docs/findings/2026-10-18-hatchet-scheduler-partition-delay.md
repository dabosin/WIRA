# Hatchet child tasks wait tens of seconds after the laptop sleeps

- **Date:** 2026-10-18
- **Engine:** `ghcr.io/hatchet-dev/hatchet/hatchet-lite:v0.110.7` (`SERVER_MSGQUEUE_KIND=postgres`)
- **Upstream:** [hatchet-dev/hatchet#5190](https://github.com/hatchet-dev/hatchet/issues/5190), open

## What we saw

A local test run with a Manual trigger, two Transforms and a 20-second Delay took 106 seconds. Each node ran in under 20 ms. The time was between a Hatchet task being queued and a worker being assigned it. The Delay step stayed `running` for 46 seconds: the 20-second sleep, then about 25 seconds until `wira-finish-delay` was assigned. The canvas highlight follows that `running` window, so the Delay looked active for the whole 46 seconds.

A later run of a trigger plus an 8-second Delay, on the same engine and the same machine, took 154 seconds. The interpreter task (the one the API triggers) was assigned in 6 ms. Every child it spawned waited 13–43 seconds:

| Child | Queued → assigned |
| --- | --- |
| start-run | 13 s |
| run-node | 43 s |
| start-delay | 27 s |
| finish-delay | 24 s |
| finish-run | 37 s |

Assigned → started → finished stayed under 30 ms. The worker has 100 slots and the machine was idle. Clocks on the host, the Hatchet container and Postgres agreed.

The laptop had woken at 23:52 local, about four minutes before the 106-second run. A Hatchet heartbeat had already been late by more than 15 minutes from an earlier sleep. The slowness was still there on the 154-second run, roughly 17 minutes after the wake. It stayed until the `hatchet-lite` container was recreated.

## Cause

After a heartbeat gap of more than a minute, Hatchet deletes the scheduler partition and creates a new id. The scheduler process keeps listening on the old id. Wake-ups for queued work are published to `<new-partition-id>_scheduler_v1`, and nothing is subscribed there. The queue then falls back to polling.

In `v0.110.7` that poll starts at 1 second. After three empty polls it doubles, up to 30 seconds, with up to 50% jitter. A missed wake-up therefore costs anywhere from under a second to about 45 seconds, and a different amount for each task. That matches the 13–43 second gaps.

The task the API triggers is scheduled on the spot, so it does not need that wake-up. Child tasks, including each node and both halves of a Delay, do.

The same code is in this image:

- `RebalanceInactiveSchedulerPartitions` deletes a partition whose `lastHeartbeat` is older than 1 minute (`pkg/repository/sqlcv1/tenants.sql`).
- The next heartbeat finds no row, inserts a new partition, and stores the new id (`UpdateSchedulerPartitionHeartbeat` in `pkg/repository/tenant.go`, `runSchedulerPartitionHeartbeat` in `internal/services/partition/partition.go`).
- The scheduler subscribes once, at start, to `SchedulerPartitionTopic` (`internal/services/scheduler/v1/scheduler.go`). It does not subscribe again when the id changes. The topic name is `<partitionId>_scheduler_v1`.
- `Queuer.loopQueue` polls on that backoff (`pkg/scheduling/v1/queuer.go`).

A host sleep pauses the Docker VM and is enough to open the heartbeat gap. The bug lasts until the engine process starts again and subscribes to the current partition. Issue 5190 reports the same behaviour on `v0.98.9` and on `main` as of 2026-10-13. It was still open when this note was written.

## The RabbitMQ trial

Restarting Hatchet on RabbitMQ made the next settled run take 9.2 seconds, with each child assigned in 9–17 ms. That restart is the workaround in the upstream issue, so the queue change and the recovery happened together.

Putting `SERVER_MSGQUEUE_KIND=postgres` back and recreating the container again:

- The first run waited 48 seconds for the interpreter while the worker reconnected, then assigned every child in under 30 ms.
- The next run, with the worker already connected, finished in 9.3 seconds. The interpreter and every child were assigned in 8–19 ms.

A warm Postgres queue is as fast as RabbitMQ was. Compose stays on Postgres. The RabbitMQ container from the trial was removed.

## What to do locally

After the machine sleeps, restart Hatchet:

```bash
docker compose restart hatchet-lite
```

Wait until the worker logs that its action listener is connected, then run again. The first run after the restart can still sit for up to a minute while the worker reconnects. The run after that should track the Delay and little else.

The upstream workaround is a healthcheck that restarts the engine when the wall clock jumps by more than 45 seconds. We have not added that.
