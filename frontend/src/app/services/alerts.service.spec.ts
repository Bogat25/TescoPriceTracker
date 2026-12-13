import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AlertsService } from './alerts.service';

describe('Alert overview', () => {
  it('shares concurrent reads, recovers on a saved alert and refreshes after removal', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const alerts = TestBed.inject(AlertsService);
    const http = TestBed.inject(HttpTestingController);
    const counts: (number | null)[] = [];
    const sidebar = alerts.overview.subscribe((res) => counts.push(res?.alerts.length ?? null));
    const home = alerts.overview.subscribe();
    const url = '/api/alerts/';
    http.expectOne(url).flush({}, { status: 503, statusText: 'Unavailable' });

    const req = { target: 'auchan:7', alertType: 'TARGET_PRICE', targetPrice: 99 } as const;
    alerts.create(req).subscribe();
    http.expectOne({ method: 'POST', url }).flush({ ...req, id: '1' });
    http.expectOne(url).flush({ alerts: [{ ...req, id: '1' }] });

    alerts.remove('1').subscribe();
    http.expectOne({ method: 'DELETE', url: url + '1' }).flush(null);
    http.expectOne(url).flush({ alerts: [] });
    expect(counts).toEqual([null, 1, 0]);
    sidebar.unsubscribe();
    home.unsubscribe();
    http.verify();
  });
});
