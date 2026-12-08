// Same-origin proxy: the browser only talks to Next, so the HttpOnly SameSite=Strict refresh cookie just works.
const API = process.env.API_URL || (process.env.VERCEL ? '' : 'http://localhost:3000');
if (!API) throw new Error('API_URL must be set when deploying the frontend to Vercel');
export default { async rewrites() { return [{ source: '/api/:path*', destination: `${API}/api/:path*` }]; } };
