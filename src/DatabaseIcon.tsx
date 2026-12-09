const paths = {
  studies: "M12 6c-3-2-7-2-10-1v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14",
  games: "M4 11a8 8 0 1 1 1 6M4 5v6h6m3-4v5l3 2",
  collection: "M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM7 12h9m-9 3h6",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  files: "M8 2h8l4 4v12H8ZM16 2v5h4M4 7v15h12",
  newspaper: "M5 5V3h16v15a3 3 0 0 1-3 3H5a2 2 0 0 1-2-2V8h4v11a2 2 0 0 1-2 2m5-14h8m-8 4h3v4h-3zm6 0h2m-2 4h2",
  database: "M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5S20 4 20 6Zm0 0v12c0 2-3.6 3.5-8 3.5S4 20 4 18V6m0 6c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  open: "M3 17V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2M3 19l3-8h16l-3 8H3Z",
  refresh: "M4 10a8 8 0 0 1 14-4l2 2m0-5v5h-5m5 6a8 8 0 0 1-14 4l-2-2m0 5v-5h5",
  pause: "M8 5v14m8-14v14",
  next: "m9 5 7 7-7 7",
} as const;

export function DatabaseIcon({ name }: { name: keyof typeof paths }) {
  return <svg className="fb-db-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}
