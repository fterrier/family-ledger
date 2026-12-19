import 'posting.dart';

class PostingResource {
  // Null represents an unassigned posting — no account chosen yet (e.g. the
  // server's balancing filler for a not-yet-categorized transaction, or a
  // preview residual echoed by :normalize). accountName is always null
  // alongside it.
  final String? account;
  final String? accountName;
  final MoneyValue units;
  final String? narration;
  final MoneyValue? cost;
  final MoneyValue? price;

  /// The posting's weight: its cost/price-adjusted value, or raw units when
  /// there's no cost/price. Server-computed and always present — never
  /// re-derived client-side.
  final MoneyValue weight;

  /// The weight valued in the list request's `convert` currency at the
  /// transaction date; null when not requested or no price path exists for
  /// the weight's currency.
  final MoneyValue? convertedWeights;

  const PostingResource({
    required this.account,
    this.accountName,
    required this.units,
    this.narration,
    this.cost,
    this.price,
    required this.weight,
    this.convertedWeights,
  });

  factory PostingResource.fromJson(Map<String, dynamic> json) =>
      PostingResource(
        account: json['account'] as String?,
        accountName: json['account_name'] as String?,
        units: MoneyValue.fromJson(json['units'] as Map<String, dynamic>),
        narration: json['narration'] as String?,
        cost: json['cost'] == null
            ? null
            : MoneyValue.fromJson(json['cost'] as Map<String, dynamic>),
        price: json['price'] == null
            ? null
            : MoneyValue.fromJson(json['price'] as Map<String, dynamic>),
        weight: MoneyValue.fromJson(json['weight'] as Map<String, dynamic>),
        convertedWeights: json['converted_weights'] == null
            ? null
            : MoneyValue.fromJson(
                json['converted_weights'] as Map<String, dynamic>,
              ),
      );
}

class TransactionResource {
  final String name;
  final String transactionDate;
  final String? payee;
  final String? narration;
  final List<PostingResource> postings;

  /// Opaque version token; sent back on update so a concurrent edit is
  /// rejected instead of overwritten.
  final String? etag;

  const TransactionResource({
    required this.name,
    required this.transactionDate,
    this.payee,
    this.narration,
    required this.postings,
    this.etag,
  });

  factory TransactionResource.fromJson(Map<String, dynamic> json) =>
      TransactionResource(
        name: json['name'] as String,
        transactionDate: json['transaction_date'] as String,
        payee: json['payee'] as String?,
        narration: json['narration'] as String?,
        postings: (json['postings'] as List)
            .map((e) => PostingResource.fromJson(e as Map<String, dynamic>))
            .toList(),
        etag: json['etag'] as String?,
      );
}

Map<String, dynamic> _transactionJson({
  required String transactionDate,
  required String? payee,
  required String? narration,
  required List<PostingPayload> postings,
}) => {
  'transaction_date': transactionDate,
  if (payee != null && payee.isNotEmpty) 'payee': payee,
  if (narration != null && narration.isNotEmpty) 'narration': narration,
  'postings': postings.map((p) => p.toJson()).toList(),
};

class TransactionCreate {
  final String transactionDate;
  final String? payee;
  final String? narration;
  final List<PostingPayload> postings;

  const TransactionCreate({
    required this.transactionDate,
    this.payee,
    this.narration,
    required this.postings,
  });

  Map<String, dynamic> toJson() => {
    'transaction': _transactionJson(
      transactionDate: transactionDate,
      payee: payee,
      narration: narration,
      postings: postings,
    ),
  };
}

class TransactionUpdate {
  final String transactionDate;
  final String? payee;
  final String? narration;
  final List<PostingPayload> postings;

  /// The edited version's etag; the server rejects the update (409) if the
  /// transaction changed since.
  final String? etag;

  const TransactionUpdate({
    required this.transactionDate,
    this.payee,
    this.narration,
    required this.postings,
    this.etag,
  });

  // Without a mask the server treats PATCH as a full replace and wipes fields
  // this edit doesn't carry: import_metadata (the importer's dedup source
  // ids), entity_metadata and tags.
  static const updateMask = 'transaction_date,payee,narration,postings';

  Map<String, dynamic> toJson() => {
    'transaction': {
      ..._transactionJson(
        transactionDate: transactionDate,
        payee: payee,
        narration: narration,
        postings: postings,
      ),
      if (etag != null) 'etag': etag,
    },
    'update_mask': updateMask,
  };
}
