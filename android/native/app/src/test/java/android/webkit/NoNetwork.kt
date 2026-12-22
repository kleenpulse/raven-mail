package android.webkit

class NoNetwork : WebResourceError() {
    override fun getErrorCode() = WebViewClient.ERROR_HOST_LOOKUP

    override fun getDescription() = "net::ERR_INTERNET_DISCONNECTED"
}
