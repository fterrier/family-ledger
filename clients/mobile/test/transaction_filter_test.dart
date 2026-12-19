import 'package:flutter_test/flutter_test.dart';
import 'package:family_ledger_mobile/core/home_view.dart';
import 'package:family_ledger_mobile/models/account.dart';
import 'package:family_ledger_mobile/screens/transactions/transaction_filter.dart';

const _account = AccountResource(
  name: 'accounts/acc_checking',
  accountName: 'Assets:Bank:Checking',
  effectiveStartDate: '2020-01-01',
);

void main() {
  group('TransactionFilter.toQueryParams', () {
    String? filterOf(TransactionFilter f) => f.toQueryParams()['filter'];

    test('empty filter returns empty map', () {
      expect(const TransactionFilter().toQueryParams(), isEmpty);
    });

    test('account filter matches the account subtree', () {
      expect(
        filterOf(const TransactionFilter(account: _account)),
        'postings.account_name:"Assets:Bank:Checking"',
      );
    });

    test('dates are inclusive, formatted yyyy-MM-dd', () {
      expect(
        filterOf(TransactionFilter(fromDate: DateTime(2025, 6))),
        'transaction_date >= "2025-06-01"',
      );
      expect(
        filterOf(TransactionFilter(toDate: DateTime(2025, 6, 30))),
        'transaction_date <= "2025-06-30"',
      );
    });

    test('terms are joined with AND', () {
      expect(
        filterOf(
          TransactionFilter(
            account: _account,
            fromDate: DateTime(2024),
            toDate: DateTime(2024, 12, 31),
          ),
        ),
        'transaction_date >= "2024-01-01" AND transaction_date <= "2024-12-31"'
        ' AND postings.account_name:"Assets:Bank:Checking"',
      );
    });

    test('currency alone matches any posting in that currency', () {
      expect(
        filterOf(const TransactionFilter(currency: 'USD')),
        'postings.units.symbol:"USD"',
      );
    });

    test('account and currency must match the same posting', () {
      expect(
        filterOf(const TransactionFilter(account: _account, currency: 'USD')),
        'postings:(account_name:"Assets:Bank:Checking" AND units.symbol = "USD")',
      );
    });

    test('lastImportOnly uses in_last_import()', () {
      expect(
        filterOf(const TransactionFilter(lastImportOnly: true)),
        'in_last_import()',
      );
    });

    test('quotes in values are escaped', () {
      expect(
        filterOf(const TransactionFilter(currency: 'A"B')),
        r'postings.units.symbol:"A\"B"',
      );
    });
  });

  group('TransactionFilter.dateRangeLabel', () {
    test('both null → null', () {
      expect(const TransactionFilter().dateRangeLabel, isNull);
    });

    test('full single year → year string', () {
      final f = TransactionFilter(
        fromDate: DateTime(2025),
        toDate: DateTime(2025, 12, 31),
      );
      expect(f.dateRangeLabel, '2025');
    });

    test('full year range → year–year string', () {
      final f = TransactionFilter(
        fromDate: DateTime(2024),
        toDate: DateTime(2025, 12, 31),
      );
      expect(f.dateRangeLabel, '2024–2025');
    });

    test('same-year months (Jun–Aug 2025)', () {
      final f = TransactionFilter(
        fromDate: DateTime(2025, 6),
        toDate: DateTime(2025, 8, 31),
      );
      expect(f.dateRangeLabel, 'Jun–Aug 2025');
    });

    test('single month (Jun 2025)', () {
      final f = TransactionFilter(
        fromDate: DateTime(2025, 6),
        toDate: DateTime(2025, 6, 30),
      );
      expect(f.dateRangeLabel, 'Jun 2025');
    });

    test('cross-year months', () {
      final f = TransactionFilter(
        fromDate: DateTime(2024, 6),
        toDate: DateTime(2025, 3, 31),
      );
      expect(f.dateRangeLabel, 'Jun 2024 – Mar 2025');
    });

    test('from-only open-ended', () {
      final f = TransactionFilter(fromDate: DateTime(2025, 6));
      expect(f.dateRangeLabel, 'From Jun 2025');
    });

    test('to-only open-ended', () {
      final f = TransactionFilter(toDate: DateTime(2025, 12, 31));
      expect(f.dateRangeLabel, 'To Dec 2025');
    });

    test('December last-day edge case — Dec 31 detected as year end', () {
      final f = TransactionFilter(
        fromDate: DateTime(2025),
        toDate: DateTime(2025, 12, 31),
      );
      expect(f.dateRangeLabel, '2025');
    });
  });

  group('TransactionFilter.isActive', () {
    test('default filter is not active', () {
      expect(const TransactionFilter().isActive, isFalse);
    });

    test('active when account set', () {
      expect(const TransactionFilter(account: _account).isActive, isTrue);
    });

    test('active when fromDate set', () {
      expect(TransactionFilter(fromDate: DateTime(2025)).isActive, isTrue);
    });

    test('active when toDate set', () {
      expect(
        TransactionFilter(toDate: DateTime(2025, 12, 31)).isActive,
        isTrue,
      );
    });

    test('active when lastImportOnly set', () {
      expect(const TransactionFilter(lastImportOnly: true).isActive, isTrue);
    });

    test('active when currency set', () {
      expect(const TransactionFilter(currency: 'USD').isActive, isTrue);
    });

    test('active when a non-default home view is the only change', () {
      expect(
        const TransactionFilter(homeView: HomeView.incomeStatement).isActive,
        isTrue,
      );
    });
  });

  group('TransactionFilter.hasMoreFilters', () {
    test('false by default', () {
      expect(const TransactionFilter().hasMoreFilters, isFalse);
    });

    test('true when currency set', () {
      expect(const TransactionFilter(currency: 'USD').hasMoreFilters, isTrue);
    });

    test('true when lastImportOnly set', () {
      expect(
        const TransactionFilter(lastImportOnly: true).hasMoreFilters,
        isTrue,
      );
    });

    test('unaffected by account or dates', () {
      expect(
        TransactionFilter(
          account: _account,
          fromDate: DateTime(2025),
          toDate: DateTime(2025, 12, 31),
        ).hasMoreFilters,
        isFalse,
      );
    });
  });

  group('TransactionFilter.copyWith', () {
    test('preserves unchanged fields', () {
      final f = TransactionFilter(
        account: _account,
        fromDate: DateTime(2025),
        toDate: DateTime(2025, 12, 31),
      );
      final copy = f.copyWith();
      expect(copy.account, f.account);
      expect(copy.fromDate, f.fromDate);
      expect(copy.toDate, f.toDate);
    });

    test('can clear account to null using sentinel', () {
      const f = TransactionFilter(account: _account);
      final copy = f.copyWith(account: null);
      expect(copy.account, isNull);
    });

    test('can clear fromDate to null using sentinel', () {
      final f = TransactionFilter(fromDate: DateTime(2025));
      final copy = f.copyWith(fromDate: null);
      expect(copy.fromDate, isNull);
    });

    test('can clear toDate to null using sentinel', () {
      final f = TransactionFilter(toDate: DateTime(2025, 12, 31));
      final copy = f.copyWith(toDate: null);
      expect(copy.toDate, isNull);
    });

    test('can update individual fields', () {
      final f = TransactionFilter(
        fromDate: DateTime(2025),
        toDate: DateTime(2025, 12, 31),
      );
      final copy = f.copyWith(fromDate: DateTime(2024));
      expect(copy.fromDate, DateTime(2024));
      expect(copy.toDate, f.toDate);
    });

    test('can set currency', () {
      const f = TransactionFilter();
      final copy = f.copyWith(currency: 'USD');
      expect(copy.currency, 'USD');
    });

    test('can clear currency to null using sentinel', () {
      const f = TransactionFilter(currency: 'USD');
      final copy = f.copyWith(currency: null);
      expect(copy.currency, isNull);
    });

    test('preserves currency when unchanged', () {
      const f = TransactionFilter(currency: 'USD');
      final copy = f.copyWith(fromDate: DateTime(2025));
      expect(copy.currency, 'USD');
    });

    test('preserves homeView when unchanged and can override it', () {
      const f = TransactionFilter(homeView: HomeView.incomeStatement);
      expect(f.copyWith(account: null).homeView, HomeView.incomeStatement);
      expect(
        f.copyWith(homeView: HomeView.balanceSheet).homeView,
        HomeView.balanceSheet,
      );
    });
  });
}
