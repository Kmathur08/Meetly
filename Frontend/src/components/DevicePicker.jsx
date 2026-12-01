// Camera and microphone choice, shared by the lobby and the in-call settings panel.
export default function DevicePicker({ media, className = '' }) {
  const field = (kind, label) => {
    const options = media.devices[kind]
    return <label className="device-field">
      <span>{label}</span>
      <select
        value={media.selected[kind]}
        onChange={(event) => media.switchDevice(kind, event.target.value)}
        disabled={options.length === 0}
      >
        {options.length === 0 && <option value="">None found</option>}
        {/* Until permission is granted the current device may not be in the list yet. */}
        {options.length > 0 && !options.some((device) => device.id === media.selected[kind]) && <option value="">Default</option>}
        {options.map((device) => <option key={device.id} value={device.id}>{device.label}</option>)}
      </select>
    </label>
  }

  return <div className={`device-picker ${className}`}>
    {field('video', 'Camera')}
    {field('audio', 'Microphone')}
  </div>
}
