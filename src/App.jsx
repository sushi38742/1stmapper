import { useState, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import './App.css';

function useDebounce(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function normalize(str) {
  return (str || '').trim().toLowerCase();
}

function matchPeople(apolloPeople, connections) {
  const confirmed = [];
  const possible = [];

  for (const person of apolloPeople) {
    const firstName = normalize(person.first_name);
    const lastName = normalize(person.last_name);
    if (!firstName && !lastName) continue;

    const exactSources = [];
    const partialSources = [];

    for (const conn of connections) {
      const cFirst = normalize(conn.firstName);
      const cLast = normalize(conn.lastName);

      if (firstName && lastName && cFirst === firstName && cLast === lastName) {
        exactSources.push(conn.source);
      } else if (firstName && lastName) {
        if (cFirst === firstName && !cLast) partialSources.push(conn.source);
        else if (cLast === lastName && !cFirst) partialSources.push(conn.source);
      }
    }

    const name = `${person.first_name || ''} ${person.last_name || ''}`.trim();
    const title = person.title || '';

    if (exactSources.length > 0) {
      confirmed.push({ name, title, sources: [...new Set(exactSources)], matchType: 'confirmed' });
    } else if (partialSources.length > 0) {
      possible.push({ name, title, sources: [...new Set(partialSources)], matchType: 'possible' });
    }
  }

  return { confirmed, possible };
}

function MatchCard({ match }) {
  const isConfirmed = match.matchType === 'confirmed';
  return (
    <div className={`card ${isConfirmed ? 'card-confirmed' : 'card-possible'}`}>
      <div className="card-name">{match.name}</div>
      {match.title && <div className="card-title">{match.title}</div>}
      <div className="card-sources">
        {match.sources.map((s, i) => (
          <span key={i} className="source-badge">{s}</span>
        ))}
      </div>
      {!isConfirmed && (
        <div className="possible-label">Possible Match — verify manually</div>
      )}
    </div>
  );
}

export default function App() {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState(null);
  const [connections, setConnections] = useState([]);
  const [csvError, setCsvError] = useState('');
  const [searchError, setSearchError] = useState('');
  const [acLoading, setAcLoading] = useState(false);
  const dropdownRef = useRef(null);
  const fileInputRef = useRef(null);
  const debouncedQuery = useDebounce(query, 300);

  useEffect(() => {
    if (debouncedQuery.length < 2) {
      setSuggestions([]);
      setShowDropdown(false);
      return;
    }
    if (selectedCompany && selectedCompany.name === debouncedQuery) return;

    setAcLoading(true);
    fetch(`/api/autocomplete?q=${encodeURIComponent(debouncedQuery)}`)
      .then((r) => r.json())
      .then((data) => {
        setSuggestions(data.organizations || []);
        setShowDropdown(true);
      })
      .catch(() => setSuggestions([]))
      .finally(() => setAcLoading(false));
  }, [debouncedQuery]);

  useEffect(() => {
    function handleClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  function handleSelect(org) {
    setSelectedCompany(org);
    setQuery(org.name);
    setShowDropdown(false);
    setSuggestions([]);
  }

  function handleCsvUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    setCsvError('');
    const sourceName = file.name.replace(/\.csv$/i, '');

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        const rows = result.data;
        const parsed = [];

        for (const row of rows) {
          const keys = Object.keys(row);
          const firstKey = keys.find((k) => /first.?name/i.test(k));
          const lastKey = keys.find((k) => /last.?name/i.test(k));

          if (firstKey || lastKey) {
            parsed.push({
              firstName: row[firstKey] || '',
              lastName: row[lastKey] || '',
              source: sourceName,
            });
          } else {
            const nameKey = keys.find((k) => /^name$/i.test(k));
            if (nameKey) {
              const parts = (row[nameKey] || '').trim().split(/\s+/);
              parsed.push({ firstName: parts[0] || '', lastName: parts.slice(1).join(' '), source: sourceName });
            }
          }
        }

        if (parsed.length === 0) {
          setCsvError('Could not parse CSV. Expected columns: "First Name", "Last Name" or "Name".');
          return;
        }

        setConnections((prev) => [...prev.filter((c) => c.source !== sourceName), ...parsed]);
        e.target.value = '';
      },
      error: () => setCsvError('Failed to parse CSV file.'),
    });
  }

  async function handleSearch(e) {
    e.preventDefault();
    if (!query.trim()) return;

    const company = selectedCompany || { name: query.trim(), domain: '' };
    setSearchError('');
    setResults(null);
    setLoading(true);

    try {
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: company.name, domain: company.domain }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');

      const people = data.people || [];
      const { confirmed, possible } = matchPeople(people, connections);
      setResults({ companyName: company.name, totalEmployees: people.length, confirmed, possible });
    } catch (err) {
      setSearchError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const sources = [...new Set(connections.map((c) => c.source))];
  const totalConnections = connections.length;

  return (
    <div className="app">
      <header className="app-header">
        <h1>1st Mapper</h1>
        <p className="subtitle">Find first-degree connections at any company</p>
      </header>

      <main className="main">
        <section className="csv-section">
          <div className="csv-header">
            <span className="section-label">
              LinkedIn Connection Lists
              {totalConnections > 0 && (
                <span className="conn-count"> · {totalConnections.toLocaleString()} contacts loaded</span>
              )}
            </span>
            <button className="upload-btn" onClick={() => fileInputRef.current?.click()}>
              + Upload CSV
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              style={{ display: 'none' }}
              onChange={handleCsvUpload}
            />
          </div>
          {csvError && <p className="error-text">{csvError}</p>}
          {sources.length > 0 ? (
            <div className="source-chips">
              {sources.map((src) => {
                const count = connections.filter((c) => c.source === src).length;
                return (
                  <span key={src} className="source-chip">
                    {src} ({count})
                    <button
                      className="chip-remove"
                      onClick={() => setConnections((prev) => prev.filter((c) => c.source !== src))}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="csv-hint">
              Upload one or more LinkedIn connection CSVs. Name each file after the team member it belongs to (e.g. <code>Alice.csv</code>).
            </p>
          )}
        </section>

        <form className="search-form" onSubmit={handleSearch}>
          <div className="search-wrapper" ref={dropdownRef}>
            <input
              className="search-input"
              type="text"
              placeholder="Which company would you like to search?"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setSelectedCompany(null); }}
              onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
              autoComplete="off"
              spellCheck={false}
            />
            {acLoading && <span className="ac-spinner" />}
            {showDropdown && suggestions.length > 0 && (
              <ul className="dropdown">
                {suggestions.map((org, i) => (
                  <li key={i} className="dropdown-item" onMouseDown={() => handleSelect(org)}>
                    {org.logo && (
                      <img src={org.logo} alt="" className="org-logo" onError={(e) => (e.target.style.display = 'none')} />
                    )}
                    <span className="org-name">{org.name}</span>
                    {org.domain && <span className="org-domain">{org.domain}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button type="submit" className="search-btn" disabled={loading || !query.trim()}>
            Search
          </button>
        </form>

        {searchError && <div className="error-banner">Error: {searchError}</div>}

        {loading && (
          <div className="loading-state">
            <div className="spinner" />
            <p>Searching for connections...</p>
          </div>
        )}

        {results && !loading && (
          <section className="results">
            <div className="results-header">
              <h2>Results for {results.companyName}</h2>
              <span className="employee-count">{results.totalEmployees.toLocaleString()} employees scanned</span>
            </div>

            {results.confirmed.length === 0 && results.possible.length === 0 ? (
              <div className="no-results">No first-degree connections found at this company</div>
            ) : (
              <>
                <p className="match-summary">
                  <strong>{results.confirmed.length}</strong> confirmed match{results.confirmed.length !== 1 ? 'es' : ''}
                  {results.possible.length > 0 && (
                    <>, <strong>{results.possible.length}</strong> possible match{results.possible.length !== 1 ? 'es' : ''}</>
                  )}
                </p>

                {results.confirmed.length > 0 && (
                  <div className="match-group">
                    <h3 className="group-label confirmed-label">Confirmed Matches</h3>
                    <div className="cards">
                      {results.confirmed.map((m, i) => <MatchCard key={i} match={m} />)}
                    </div>
                  </div>
                )}

                {results.possible.length > 0 && (
                  <div className="match-group">
                    <h3 className="group-label possible-label">Possible Matches</h3>
                    <div className="cards">
                      {results.possible.map((m, i) => <MatchCard key={i} match={m} />)}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
