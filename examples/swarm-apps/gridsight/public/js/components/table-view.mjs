// Table view component — renders a simple, filterable row table.
// Plain ES module, no build step.

let currentFilter = '';
let currentRows = [];

/** Set the rows rendered by the table view. */
export function setRows(rows = []) {
    currentRows = Array.isArray(rows) ? rows : [];
}

/** Set the free-text filter applied to the rows. */
export function setFilter(query = '') {
    currentFilter = String(query ?? '').trim().toLowerCase();
}

/** Return the rows currently visible after filtering. */
export function getVisibleRows() {
    if (!currentFilter) return [...currentRows];
    return currentRows.filter((row) =>
        Object.values(row ?? {}).some((cell) =>
            String(cell ?? '').toLowerCase().includes(currentFilter)
        )
    );
}

/**
 * Render the table into a container element.
 * @param {HTMLElement} container
 * @returns {HTMLElement|null}
 */
export function renderTableView(container) {
    if (!container) return null;

    const table = document.createElement('table');
    table.className = 'gs-table-view';

    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    const columns = Object.keys(currentRows[0] ?? {});
    for (const column of columns) {
        const th = document.createElement('th');
        th.textContent = column;
        headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const body = document.createElement('tbody');
    for (const row of getVisibleRows()) {
        const tr = document.createElement('tr');
        for (const column of columns) {
            const td = document.createElement('td');
            td.textContent = String(row?.[column] ?? '');
            tr.appendChild(td);
        }
        body.appendChild(tr);
    }
    table.appendChild(body);

    container.replaceChildren(table);
    return table;
}

export default renderTableView;
