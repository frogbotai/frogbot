import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import {
  type DisplayColumnItem,
  DisplayColumnList,
} from '../../../../packages/ui/src/admin/views/controls/DisplayControl.client';

const start: DisplayColumnItem[] = [
  { accessor: 'title', active: true, label: 'Title' },
  { accessor: 'status', active: true, label: 'Status' },
  { accessor: 'priority', active: false, label: 'Priority' },
  { accessor: 'due', active: true, label: 'Due date' },
  { accessor: 'owner', active: false, label: 'Owner' },
];

const theme = document.documentElement.dataset.galleryTheme ?? 'light';

function Fixture() {
  const [items, setItems] = useState(start);

  return (
    <div data-fb-ui="" data-theme={theme} id="g" style={{ padding: 16, width: 480 }}>
      <output data-columns hidden>
        {JSON.stringify(items.map(({ accessor, active }) => (active ? accessor : `-${accessor}`)))}
      </output>
      <div
        className="popup__scroll-container"
        style={{
          background: 'var(--color-bg-menu)',
          borderRadius: 'var(--radius-medium)',
          boxShadow: 'var(--elevation-400-menu-panel)',
          maxHeight: 360,
          overflowY: 'auto',
          padding: 'var(--spacer-1)',
          width: 260,
        }}
      >
        <DisplayColumnList
          dragLabel="Drag to reorder"
          items={items}
          onMove={({ fromIndex, toIndex }) =>
            setItems((current) => {
              const next = [...current];
              const [moved] = next.splice(fromIndex, 1);

              next.splice(toIndex, 0, moved);

              return next;
            })
          }
          onToggle={(accessor) =>
            setItems((current) =>
              current.map((item) =>
                item.accessor === accessor ? { ...item, active: !item.active } : item,
              ),
            )
          }
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Fixture />);
