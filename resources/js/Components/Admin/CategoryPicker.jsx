import { useState } from 'react';

/** Selecting an ancestor deliberately assigns the product to that level. */
export default function CategoryPicker({ categories = [], value, onChange, className = '' }) {
  const [query, setQuery] = useState('');
  const selected = categories.find(category => String(category.id) === String(value));
  const path = selected?.path_ids || (selected ? [selected.id] : []);
  const roots = categories.filter(category => !category.parent_id && category.hierarchy_valid !== false);
  const childrenOf = id => categories.filter(category => String(category.parent_id) === String(id) && category.hierarchy_valid !== false);
  const levels = [roots, path[0] ? childrenOf(path[0]) : [], path[1] ? childrenOf(path[1]) : []];

  const normalized = query.trim().toLowerCase();
  const quickMatches = normalized
    ? categories
        .filter(
          category =>
            category.hierarchy_valid !== false &&
            String(category.label || category.name || '').toLowerCase().includes(normalized)
        )
        .slice(0, 8)
    : [];

  return (
    <div className="space-y-3">
      {categories.length > 0 && (
        <div className="relative">
          <input
            type="search"
            aria-label="Quick search categories"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Quick search category path…"
            className="w-full rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
          />
          {normalized !== '' && (
            <div className="mt-1.5 rounded-xl border border-gray-200 bg-white shadow-sm divide-y divide-gray-100 max-h-44 overflow-y-auto">
              {quickMatches.length ? (
                quickMatches.map(category => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => {
                      onChange(String(category.id));
                      setQuery('');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-orange-50 hover:text-orange-700 transition-colors"
                  >
                    {category.label || category.name}
                    {category.is_active === false ? ' (inactive)' : ''}
                  </button>
                ))
              ) : (
                <p className="px-3 py-2 text-xs text-gray-400">No matching categories found.</p>
              )}
            </div>
          )}
        </div>
      )}

      {['Category', 'Subcategory', 'Sub-subcategory'].map((label, index) => (
        <label key={label} className="block text-xs font-medium text-gray-600">
          <span className="mb-1 block">{label}{index > 0 ? ' (optional)' : ''}</span>
          <select aria-label={label} value={path[index] || ''} disabled={index > 0 && levels[index].length === 0}
            onChange={event => onChange(event.target.value || path[index - 1] || '')}
            className={`${className} disabled:bg-gray-50 disabled:text-gray-400`} required={index === 0}>
            <option value="">{index === 0 ? 'Select category' : levels[index].length ? 'Keep product in parent category' : 'No subcategories available'}</option>
            {levels[index].map(category => <option key={category.id} value={category.id}>{category.name}{category.is_active === false ? ' (inactive)' : ''}</option>)}
            {index === 0 && selected && !roots.some(category => category.id === path[0]) && <option value={path[0]}>{selected.label || selected.name} (existing path)</option>}
          </select>
        </label>
      ))}
      <p className="text-xs text-gray-500">{selected ? `Assigned to: ${selected.label || selected.name}` : 'Choose a category. You may stop at any level.'}</p>
    </div>
  );
}
