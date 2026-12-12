import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Chart,
  EmptyState,
  Stat,
  StatGrid,
} from '@frogbotai/ui';
import type { AdminViewServerProps } from 'frogbot';

import { dollars } from '../home/numbers';
import { PERIOD_DAYS, revenue } from './revenue';

const change = (now = 0, before = 0) =>
  before ? (now - before) / before : undefined;

/**
 * The Revenue tab on Invoices: what was billed and paid in the last 30 days against the 30 before,
 * what is still owed, bars for each over the last four periods, and the same split by client.
 */
export async function RevenueView({ initPageResult }: AdminViewServerProps) {
  const r = await revenue({ req: initPageResult.req });

  if (!r.invoices) {
    return (
      <EmptyState
        description="Billed and paid amounts show here once an invoice is sent."
        title="No invoices sent yet"
      />
    );
  }

  const last = r.labels.length - 1;
  const versus = `vs the ${PERIOD_DAYS} days before`;

  return (
    <div className="agency-revenue">
      <StatGrid className="agency-numbers" columns={4}>
        <Card>
          <CardContent>
            <Stat
              change={change(r.billed[last], r.billed[last - 1])}
              changeLabel={versus}
              label={`Billed, last ${PERIOD_DAYS} days`}
              trend={r.billed}
              value={dollars(r.billed[last] ?? 0)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Stat
              change={change(r.paid[last], r.paid[last - 1])}
              changeLabel={versus}
              label={`Paid, last ${PERIOD_DAYS} days`}
              trend={r.paid}
              value={dollars(r.paid[last] ?? 0)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Stat label="Outstanding" value={dollars(r.outstanding)} />
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Stat label="Overdue" value={dollars(r.overdue)} />
            <p className="agency-numbers__note">
              {r.overdueCount === 1
                ? '1 invoice'
                : `${r.overdueCount} invoices`}
            </p>
          </CardContent>
        </Card>
      </StatGrid>
      <Card>
        <CardHeader>
          <CardTitle>Billed and paid, in {PERIOD_DAYS}-day periods</CardTitle>
        </CardHeader>
        <CardContent>
          <Chart
            format={{ format: 'currency' }}
            height={240}
            labels={r.labels}
            series={[
              { name: 'Billed', values: r.billed },
              { name: 'Paid', values: r.paid },
            ]}
            type="bar"
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>By client, all time</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="agency-revenue__table">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Billed</th>
                <th scope="col">Paid</th>
                <th scope="col">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {r.clients.map((client) => (
                <tr key={client.id}>
                  <th scope="row">
                    <a
                      className="agency-revenue__client fb-slide-right-1"
                      href={`/collections/clients/${client.id}`}
                    >
                      {client.name}
                    </a>
                  </th>
                  <td>{dollars(client.billed)}</td>
                  <td>{dollars(client.paid)}</td>
                  <td>
                    {client.outstanding ? dollars(client.outstanding) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
