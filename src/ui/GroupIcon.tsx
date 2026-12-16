// Group chat indicator drawn as a vector icon, so groups stand out from 1-on-1 contacts.
export function GroupIcon() {
  return (
    <svg class="group-icon" width="15" height="15" viewBox="0 0 16 16" role="img" aria-label="Group">
      <title>Group</title>
      <g fill="currentColor">
        <circle cx="5.8" cy="5.2" r="2.5" />
        <path d="M1.2 13.6 C1.2 10.6 3.2 9.1 5.8 9.1 C8.4 9.1 10.4 10.6 10.4 13.6 Z" />
        <circle cx="11.3" cy="5.9" r="2" />
        <path d="M10.5 9.5 C10.8 9.4 11.1 9.4 11.4 9.4 C13.4 9.4 14.8 10.8 14.8 13.6 H11.3 C11.3 11.8 10.9 10.4 10.5 9.5 Z" />
      </g>
    </svg>
  );
}
