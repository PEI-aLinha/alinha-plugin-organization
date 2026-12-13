package pt.alinha.organization.internal.web

private const val DEFAULT_PAGE_SIZE = 20
private const val MAX_PAGE_SIZE = 100

/** `page` below 0 or `pageSize` outside 1..100: `400` `VALIDATION_FAILED` naming [field]. */
class InvalidPageException(val field: String) : RuntimeException("Invalid query parameter $field")

/** A page of a list, as the contract's `PageMeta` plus `items`. */
data class PageView<T>(val items: List<T>, val page: Int, val pageSize: Int, val total: Long)

/**
 * Additive paging (never an incompatible change): without `page` and without `pageSize` the whole list, exactly as
 * before; with either, a [PageView] (`page` defaults to 0, `pageSize` to 20). [this] must already be in a stable order.
 * A page past the end is empty, with the right total.
 */
internal fun <T> List<T>.pagedOrAll(page: Int?, pageSize: Int?): Any {
    if (page == null && pageSize == null) return this
    val number = page ?: 0
    val size = pageSize ?: DEFAULT_PAGE_SIZE
    if (number < 0) throw InvalidPageException("page")
    if (size !in 1..MAX_PAGE_SIZE) throw InvalidPageException("pageSize")
    val from = number.toLong() * size
    val items = if (from >= this.size) emptyList() else subList(from.toInt(), minOf(this.size.toLong(), from + size).toInt())
    return PageView(items, number, size, this.size.toLong())
}
