import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Folder, Check } from 'lucide-react';
import { api } from '../api/client.js';

export function LibraryLocation() {
  const queryClient = useQueryClient();
  const location = useQuery({ queryKey: ['admin-config'], queryFn: api.getConfig, refetchInterval: 5000 });
  const [destination, setDestination] = useState<string | null>(null);
  const [verified, setVerified] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const refresh = () => queryClient.invalidateQueries();
  const prepare = useMutation({ mutationFn: api.prepareLibraryRelocation, onSuccess: (result) => { setMessage(result.runtime === 'container' ? 'Backup and file checks saved. You can now copy the library and update the Docker folder mapping.' : 'Backup and file checks saved. You can now copy the library and reconnect its server mount.'); setVerified(null); refresh(); } });
  const verify = useMutation({ mutationFn: api.verifyLibraryRelocation, onSuccess: (result) => { setVerified(result.photosPath); setMessage(`${result.photoCount} photos and their existing sidecars match. Confirm to use this location.`); } });
  const complete = useMutation({ mutationFn: api.completeLibraryRelocation, onSuccess: () => { setVerified(null); setDestination(null); setMessage('Library location saved. Comments, tags and album memberships are preserved.'); refresh(); } });
  const cancel = useMutation({ mutationFn: api.cancelLibraryRelocation, onSuccess: () => { setVerified(null); setDestination(null); setMessage('Original library verified. Relocation cancelled.'); refresh(); } });
  const pending = prepare.isPending || verify.isPending || complete.isPending || cancel.isPending;
  const data = location.data;
  const target = destination ?? data?.photosPath ?? data?.mountPath ?? '/library';
  const error = prepare.error || verify.error || complete.error || cancel.error;
  const begin = () => {
    if (!window.confirm('Prepare a safe library relocation? A database backup and file fingerprints will be saved. Editing and indexing will pause until you complete or cancel the move. Large libraries may take some time to check.')) return;
    setMessage(''); prepare.mutate();
  };

  return <section className="card library-location" aria-labelledby="library-location-heading">
    <h2 id="library-location-heading"><Folder size={18} /> Photo Library</h2>
    {location.isLoading && <p role="status">Loading library location…</p>}
    {location.error && <p role="alert">Could not load the library location. <button className="btn btn-ghost" onClick={() => location.refetch()}>Retry</button></p>}
    {data && <>
      <dl className="library-location-details">
        {data.hostPath && <><dt>Folder on Docker host</dt><dd>{data.hostPath}</dd></>}
        <dt>{data.runtime === 'container' ? 'Library folder inside Photo Viewer' : 'Photo library folder'}</dt><dd>{data.photosPath || 'Not configured'}</dd>
        <dt>New annotations</dt><dd>{data.annotationStorage === 'local' ? 'App data on this server · source photos and sidecars stay unchanged' : 'Metadata and stories saved beside the photos'}</dd>
        <dt>Status</dt><dd>{data.relocation ? 'Relocation in progress · editing and indexing paused' : data.available ? 'Available' : 'Unavailable · check the drive or NAS mount'}</dd>
      </dl>
      <p>Moving the same collection keeps its comments, tags and album memberships. Keep every photo in the same relative folder, including any sidecar files.</p>
      {!data.relocation && <button className="btn btn-primary" onClick={begin} disabled={pending || data.busy || !data.available}>{prepare.isPending ? 'Preparing backup and file checks…' : 'Relocate Library'}</button>}
      {data.relocation && <>
        <ol className="library-relocation-steps">
          <li><strong>Backup prepared.</strong> File checks cover {data.relocation.photoCount} indexed photos and their existing sidecars. The database backup is saved in the app’s data folder: <code>{data.relocation.backup}</code>.</li>
          <li><strong>Copy and reconnect.</strong> Copy the complete library to the new drive or NAS. {data.runtime === 'container' ? <>Stop the container, change <code>LIBRARY_PATH</code> on its Docker host, and recreate the container.</> : <>Stop the Photo Viewer service and have an administrator reconnect the server’s library mount to the new location.</>} Keep the app’s data folder, including annotations and this relocation record. Return here after restarting.</li>
          <li><strong>Verify and confirm.</strong> Verify the new location below. Every recorded file must match before the switch is allowed.</li>
        </ol>
        <label htmlFor="library-destination">{data.runtime === 'container' ? 'Library folder inside the container' : 'Photo library folder on the server'}</label>
        <input id="library-destination" className="input" value={target} disabled={pending} onChange={event => { setDestination(event.target.value); setVerified(null); setMessage(''); verify.reset(); complete.reset(); }} aria-describedby="library-destination-help" />
        <p id="library-destination-help">{data.runtime === 'container' ? <>Usually <code>/library</code>. Choose a subfolder if your Docker mapping contains the collection’s parent folder. This is a container path; host folders and NAS connections are configured on the Docker host.</> : <>Use the mounted folder on this server, or a subfolder containing the collection. An administrator configures the NAS connection and library identity.</>}</p>
        <div className="library-location-actions">
          <button className="btn btn-primary" disabled={pending || !target.trim()} onClick={() => { setVerified(null); setMessage(''); verify.mutate(target); }}>{verify.isPending ? 'Checking every recorded file…' : 'Verify Location'}</button>
          {verified === target && <button className="btn btn-primary" disabled={pending} onClick={() => complete.mutate(target)}><Check size={16} />{complete.isPending ? 'Rechecking and saving…' : 'Confirm Location'}</button>}
          <button className="btn btn-ghost" disabled={pending} onClick={() => { setMessage(''); cancel.mutate(); }}>{cancel.isPending ? 'Checking original library…' : 'Cancel Relocation'}</button>
        </div>
        <p>Cancel checks the original library before resuming edits. If you already changed the mount, reconnect the original location first.</p>
      </>}
    </>}
    {pending && <p role="status">{prepare.isPending ? 'Creating the recovery backup and reading the original files. Keep this page open.' : 'Reading files to verify their contents. Large libraries and NAS connections can take some time.'}</p>}
    {error && <p role="alert" className="library-location-error">{error instanceof Error ? error.message : 'The operation failed. Retry after checking the library connection.'}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
