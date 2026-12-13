import { TranslatePipe } from '../shared/translate.pipe';
import { Icon } from '../shared/icon';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../services/auth.service';

@Component({
  selector: 'app-user-settings',
  imports: [RouterLink, TranslatePipe, Icon],
  templateUrl: './user-settings.html',
  styleUrl: './user-settings.scss',
})
export class UserSettings implements OnInit {
  readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly userName = signal('');
  readonly userId = signal('');

  ngOnInit(): void {
    this.auth.checkSession().subscribe((user) => {
      if (!user) {
        this.auth.login(window.location.href);
        return;
      }
      this.userName.set(user.name);
      const sub =
        user.sub ??
        user.claims?.find((c) => c.type === 'sub')?.value ??
        user.claims?.find((c) => c.type.endsWith('/nameidentifier'))?.value ??
        '';
      this.userId.set(sub);
      this.loading.set(false);
    });
  }
}
