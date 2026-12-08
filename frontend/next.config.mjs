// Same-origin proxy: the browser only talks to Next, so the HttpOnly SameSite=Strict refresh cookie just works.
const API = process.env.API_URL || 'http://localhost:3000';
export default { async rewrites() { return [{ source: '/api/:path*', destination: `${API}/api/:path*` }]; } };
