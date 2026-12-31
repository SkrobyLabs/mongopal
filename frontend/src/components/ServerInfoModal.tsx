import { useState, useCallback } from 'react'
import { LockKeyhole, Server } from 'lucide-react'
import type { WailsAppBindings } from '../types/wails'
import { Bytes, Metric, MetricGroup, MetricsDialog } from './structure/MetricsDialog'
import ServerRaw from './structure/ServerRaw'
import { useInspection } from './structure/useInspection'
import './structure/server.css'

type ServerInfo = NonNullable<Awaited<ReturnType<WailsAppBindings['GetServerInfo']>>>

export interface ServerInfoModalProps {
  connectionId: string
  connectionName: string
  onClose: () => void
}

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const parts: string[] = []
  if (days) parts.push(`${days}d`)
  if (hours) parts.push(`${hours}h`)
  if (seconds >= 60) parts.push(`${minutes}m`)
  if (seconds % 60 || !parts.length) parts.push(`${seconds % 60}s`)
  return parts.join(' ')
}

function serverSummary(name: string, info: ServerInfo) {
  const { host, status, replicaSet } = info
  const lines = [
    `Server: ${name}`,
    `Version: ${info.serverVersion || 'N/A'}`,
    `FCV: ${info.fcv || 'N/A'}`,
    `Topology: ${info.topology}`,
  ]
  if (info.readOnly) lines.push('Read-only: Yes')
  if (status?.storageEngine) lines.push(`Storage Engine: ${status.storageEngine}`)
  if (host) {
    lines.push(`Host: ${host.hostname}`)
    lines.push(`OS: ${host.os} (${host.arch})`)
    lines.push(`CPUs: ${host.cpus}, Memory: ${host.memoryMB.toLocaleString()} MB`)
  }
  if (status) {
    lines.push(`Uptime: ${formatUptime(status.uptime)}`)
    lines.push(`Connections: ${status.connsCurrent} current, ${status.connsAvailable} available`)
    lines.push(`Memory: ${status.memResident} MB resident, ${status.memVirtual} MB virtual`)
  }
  if (replicaSet)
    lines.push(`Replica Set: ${replicaSet.name} (${replicaSet.members?.length ?? 0} members)`)
  return lines.join('\n')
}

function ReplicaSetTable({ set }: { set: NonNullable<ServerInfo['replicaSet']> }) {
  return (
    <section className="structure-metric-group">
      <h3 className="eyebrow">
        Replica set · <span className="normal-case">{set.name}</span>
      </h3>
      <div role="region" aria-label="Replica set members" tabIndex={0} className="overflow-auto">
        <table className="server-members">
          <thead>
            <tr>
              {['Member', 'State', 'Health', 'Uptime', 'Optime', 'Sync source'].map((heading) => (
                <th scope="col" key={heading}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {set.members?.map((member) => (
              <tr key={member.id}>
                <td className="font-mono">
                  {member.name}
                  {member.self && <span className="text-primary"> (self)</span>}
                </td>
                <td>{member.stateStr}</td>
                <td>
                  {member.health === 1 ? (
                    <span className="text-success">OK</span>
                  ) : (
                    <span className="text-error">DOWN</span>
                  )}
                </td>
                <td>{formatUptime(member.uptime)}</td>
                <td title={member.optimeDate}>
                  {member.optimeDate ? new Date(member.optimeDate).toLocaleString() : '—'}
                </td>
                <td className="font-mono">{member.syncSource || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Summary({ info }: { info: ServerInfo }) {
  const { host, status, replicaSet, errors } = info
  return (
    <div className="space-y-3">
      <div className="server-groups">
        <MetricGroup title="Server">
          <Metric label="Version">{info.serverVersion || 'Unavailable'}</Metric>
          <Metric label="FCV">
            {info.fcv || (
              <span className="text-warning" title={info.fcvError}>
                Unavailable
              </span>
            )}
          </Metric>
          <Metric label="Topology">{info.topology}</Metric>
          {status?.storageEngine && <Metric label="Storage engine">{status.storageEngine}</Metric>}
          {status && <Metric label="Uptime">{formatUptime(status.uptime)}</Metric>}
          {info.readOnly && (
            <Metric label="Access">
              <span className="text-warning flex items-center gap-1">
                <LockKeyhole size={14} />
                Read-only
              </span>
            </Metric>
          )}
        </MetricGroup>
        {host ? (
          <MetricGroup title="Host">
            <Metric label="Hostname">{host.hostname || '—'}</Metric>
            <Metric label="OS">{host.os || '—'}</Metric>
            {host.arch && <Metric label="Architecture">{host.arch}</Metric>}
            <Metric label="CPUs">{host.cpus.toLocaleString()}</Metric>
            <Metric label="Memory">
              <Bytes value={host.memoryMB * 1024 * 1024} />
            </Metric>
          </MetricGroup>
        ) : (
          errors?.hostInfo && (
            <MetricGroup title="Host">
              <Metric label="Host info">Unavailable</Metric>
            </MetricGroup>
          )
        )}

        {status ? (
          <>
            <MetricGroup title="Connections">
              <Metric label="Current">{status.connsCurrent.toLocaleString()}</Metric>
              <Metric label="Available">{status.connsAvailable.toLocaleString()}</Metric>
              <Metric label="Active">{status.connsActive.toLocaleString()}</Metric>
              <Metric label="Total created">{status.connsTotalCreated.toLocaleString()}</Metric>
            </MetricGroup>
            <MetricGroup title="Operations">
              <Metric label="Query">{status.opsQuery.toLocaleString()}</Metric>
              <Metric label="Insert">{status.opsInsert.toLocaleString()}</Metric>
              <Metric label="Update">{status.opsUpdate.toLocaleString()}</Metric>
              <Metric label="Delete">{status.opsDelete.toLocaleString()}</Metric>
              <Metric label="Get more">{status.opsGetmore.toLocaleString()}</Metric>
              <Metric label="Command">{status.opsCommand.toLocaleString()}</Metric>
            </MetricGroup>
            <MetricGroup title="Memory">
              <Metric label="Resident">{status.memResident.toLocaleString()} MB</Metric>
              <Metric label="Virtual">{status.memVirtual.toLocaleString()} MB</Metric>
            </MetricGroup>
            <MetricGroup title="Network">
              <Metric label="In">
                <Bytes value={status.networkBytesIn} />
              </Metric>
              <Metric label="Out">
                <Bytes value={status.networkBytesOut} />
              </Metric>
              <Metric label="Requests">{status.networkRequests.toLocaleString()}</Metric>
            </MetricGroup>
          </>
        ) : (
          errors?.serverStatus && (
            <MetricGroup title="Status">
              <Metric label="Server status">Unavailable</Metric>
            </MetricGroup>
          )
        )}
      </div>
      {replicaSet && <ReplicaSetTable set={replicaSet} />}
      {(!!info.modules?.length || info.gitVersion || info.openSSLVersion) && (
        <MetricGroup title="Build">
          {!!info.modules?.length && <Metric label="Modules">{info.modules.join(', ')}</Metric>}
          {info.gitVersion && (
            <Metric label="Git version">
              <code>{info.gitVersion}</code>
            </Metric>
          )}
          {info.openSSLVersion && <Metric label="OpenSSL">{info.openSSLVersion}</Metric>}
        </MetricGroup>
      )}
      {(info.maxBsonSize > 0 || info.maxMsgSize > 0 || info.maxWriteBatch > 0) && (
        <MetricGroup title="Limits">
          {info.maxBsonSize > 0 && (
            <Metric label="BSON document">
              <Bytes value={info.maxBsonSize} />
            </Metric>
          )}
          {info.maxMsgSize > 0 && (
            <Metric label="Message">
              <Bytes value={info.maxMsgSize} />
            </Metric>
          )}
          {info.maxWriteBatch > 0 && (
            <Metric label="Write batch">{info.maxWriteBatch.toLocaleString()} operations</Metric>
          )}
        </MetricGroup>
      )}
      {errors && Object.keys(errors).length > 0 && (
        <MetricGroup title="Errors">
          {Object.entries(errors).map(([command, message]) => (
            <Metric key={command} label={command}>
              <span className="text-error">{message}</span>
            </Metric>
          ))}
        </MetricGroup>
      )}
    </div>
  )
}

export default function ServerInfoModal({
  connectionId,
  connectionName,
  onClose,
}: ServerInfoModalProps) {
  const [raw, setRaw] = useState(false)
  const [source, setSource] = useState<'serverStatus' | 'replSetGetStatus'>('serverStatus')
  const [search, setSearch] = useState('')
  const load = useCallback(async () => {
    const result = await window.go?.main?.App?.GetServerInfo(connectionId)
    if (!result) throw new Error('Server information unavailable')
    return result
  }, [connectionId])
  const {
    result: info,
    loading,
    error,
    refresh,
  } = useInspection(load, 'Failed to load server info')

  return (
    <MetricsDialog
      title="Server Info"
      target={connectionName}
      icon={Server}
      onClose={onClose}
      refresh={refresh}
      loading={loading}
      error={error}
      copyLabel="Copy Summary"
      copyContent={info && (() => serverSummary(connectionName, info))}
      modes={
        <div className="segmented" role="group" aria-label="Server information view">
          <button aria-pressed={!raw} onClick={() => setRaw(false)}>
            Summary
          </button>
          <button aria-pressed={raw} onClick={() => setRaw(true)}>
            Raw
          </button>
        </div>
      }
    >
      {info &&
        (raw ? (
          <ServerRaw
            serverStatus={info.rawServerStatus}
            replSetGetStatus={info.rawReplStatus}
            source={source}
            setSource={setSource}
            search={search}
            setSearch={setSearch}
          />
        ) : (
          <Summary info={info} />
        ))}
    </MetricsDialog>
  )
}
