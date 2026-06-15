export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { company, domain } = req.body;
  if (!company) {
    return res.status(400).json({ error: 'Company name is required' });
  }

  const APOLLO_API_KEY = process.env.APOLLO_API_KEY;
  if (!APOLLO_API_KEY) {
    return res.status(500).json({ error: 'Apollo API key not configured' });
  }

  let allPeople = [];
  let page = 1;
  const perPage = 100;
  const maxPages = 10;

  try {
    while (page <= maxPages) {
      const body = {
        api_key: APOLLO_API_KEY,
        q_organization_name: company,
        page,
        per_page: perPage,
        person_titles: [],
      };
      if (domain) body.q_organization_domains = [domain];

      const response = await fetch('https://api.apollo.io/v1/mixed_people/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const err = await response.text();
        return res.status(response.status).json({ error: `Apollo API error: ${err}` });
      }

      const data = await response.json();
      const people = data.people || [];
      allPeople = allPeople.concat(people);

      const pagination = data.pagination || {};
      const totalPages = pagination.total_pages || 1;

      if (page >= totalPages || people.length === 0) break;
      page++;
    }

    return res.status(200).json({ people: allPeople });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
