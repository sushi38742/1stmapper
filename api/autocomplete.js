export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { q } = req.query;
  if (!q || q.length < 2) {
    return res.status(200).json({ organizations: [] });
  }

  const APOLLO_API_KEY = process.env.APOLLO_API_KEY;
  if (!APOLLO_API_KEY) {
    return res.status(500).json({ error: 'Apollo API key not configured' });
  }

  try {
    const response = await fetch(
      `https://api.apollo.io/v1/mixed_companies/search`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: APOLLO_API_KEY,
          q_organization_name: q,
          page: 1,
          per_page: 15,
        }),
      }
    );

    if (!response.ok) {
      const err = await response.text();
      return res.status(response.status).json({ error: `Apollo API error: ${err}` });
    }

    const data = await response.json();
    const orgs = (data.organizations || []).slice(0, 15).map((o) => ({
      name: o.name,
      domain: o.primary_domain || o.website_url || '',
      logo: o.logo_url || '',
    }));

    return res.status(200).json({ organizations: orgs });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
