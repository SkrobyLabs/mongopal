import { Plus, X } from 'lucide-react'
import type { ConnectionFormData, ConnectionType, HostPort, ValidationError } from '../ConnectionFormTypes'
import type { Folder } from '../../contexts/ConnectionContext'
import { folderPath } from '../connectionDirectory'
import { FieldWithError } from '../components/FieldWithError'

interface ConnectionTabProps {
  data: ConnectionFormData
  errors: ValidationError[]
  folders: Folder[]
  onChange: (updates: Partial<ConnectionFormData>) => void
}

export function ConnectionIdentityFields({ data, errors, folders, onChange }: ConnectionTabProps) {
  const folderMap = new Map(folders.map(folder => [folder.id, folder]))
  return (
    <div className="connection-grid">
      <FieldWithError field="name" label="Connection Name" errors={errors} required>
        <input value={data.name} onChange={event => onChange({ name: event.target.value })} className="input"
          placeholder="My MongoDB Connection" data-testid="connection-name" data-dialog-initial />
      </FieldWithError>
      <FieldWithError field="folderId" label="Folder">
        <select value={data.folderId ?? ''} onChange={event => onChange({ folderId: event.target.value })} className="input">
          <option value="">No folder</option>
          {folders.map(folder => <option key={folder.id} value={folder.id}>{folderPath(folderMap, folder.id)}</option>)}
        </select>
      </FieldWithError>
    </div>
  )
}

export function ConnectionTab(props: ConnectionTabProps) {
  const { data, errors, onChange } = props
  const multiple = data.connectionType === 'replicaset' || data.connectionType === 'sharded'

  function updateType(connectionType: ConnectionType) {
    const hosts = data.hosts.length ? data.hosts : [{ host: 'localhost', port: 27017 }]
    onChange({ connectionType, hosts })
  }

  function updateHost(index: number, change: Partial<HostPort>) {
    onChange({ hosts: data.hosts.map((host, row) => row === index ? { ...host, ...change } : host) })
  }

  return (
    <div className="connection-stack">
      <ConnectionIdentityFields {...props} />
      <div className={data.connectionType === 'replicaset' ? 'connection-grid' : ''}>
        <FieldWithError field="connectionType" label="Connection Type" required>
          <select className="input" value={data.connectionType} data-testid="connection-type-select"
            onChange={event => updateType(event.target.value as ConnectionType)}>
            <option value="standalone">Standalone</option>
            <option value="replicaset">Replica Set</option>
            <option value="sharded">Sharded Cluster</option>
            <option value="srv">DNS SRV</option>
          </select>
        </FieldWithError>
        {data.connectionType === 'replicaset' && (
          <FieldWithError field="replicaSetName" label="Replica Set Name" errors={errors} required>
            <input className="input" value={data.replicaSetName ?? ''} onChange={event => onChange({ replicaSetName: event.target.value })}
              placeholder="rs0" data-testid="replica-set-name" />
          </FieldWithError>
        )}
      </div>
      {data.connectionType === 'srv' ? (
        <FieldWithError field="srvHostname" label="SRV Hostname" errors={errors} required>
          <input className="input" value={data.srvHostname} onChange={event => onChange({ srvHostname: event.target.value })}
            placeholder="cluster0.mongodb.net" data-testid="srv-hostname" spellCheck={false} />
        </FieldWithError>
      ) : (
        <div className="space-y-2">
          {(multiple ? data.hosts : data.hosts.slice(0, 1)).map((host, index) => (
            <div className="connection-host" key={index}>
              <FieldWithError field={`hosts[${index}].host`} errors={errors} required
                label={multiple ? `${data.connectionType === 'replicaset' ? 'Replica Set Host' : 'Mongos Router'} ${index + 1}` : 'Host'}>
                <input className="input" value={host.host} onChange={event => updateHost(index, { host: event.target.value })}
                  placeholder="localhost or 192.168.1.1" spellCheck={false} />
              </FieldWithError>
              <FieldWithError field={`hosts[${index}].port`} label="Port" errors={errors} required>
                <input className="input" type="number" value={host.port || ''} min={1} max={65535}
                  onChange={event => updateHost(index, { port: Number(event.target.value) })} />
              </FieldWithError>
              {multiple && data.hosts.length > 1 && (
                <button className="icon-btn" title="Remove host" aria-label={`Remove host ${index + 1}`}
                  onClick={() => onChange({ hosts: data.hosts.filter((_, row) => row !== index) })}><X size={15} /></button>
              )}
            </div>
          ))}
          {multiple && (
            <button className="btn btn-secondary" onClick={() => onChange({ hosts: [...data.hosts, { host: '', port: 27017 }] })}>
              <Plus size={15} /> Add Host
            </button>
          )}
        </div>
      )}
      <FieldWithError field="defaultDatabase" label="Default Database">
        <input className="input" value={data.defaultDatabase ?? ''} onChange={event => onChange({ defaultDatabase: event.target.value })}
          placeholder="Optional" spellCheck={false} />
      </FieldWithError>
    </div>
  )
}
