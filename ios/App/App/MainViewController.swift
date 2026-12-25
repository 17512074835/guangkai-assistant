import UIKit
import Capacitor
import WebKit

/// 广开智能答题助手 iOS 主视图控制器：
/// 在 Capacitor 标准桥接控制器基础上，启用 WKWebView 的「左缘右滑返回上一页」手势，
/// 让 hash 路由的历史栈（pushState / popstate）与 iOS 系统返回手势一致；
/// 其余行为（状态栏、安全区、键盘、文件选择）沿用 Capacitor 默认实现。
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // 允许系统级「从左缘向右滑」返回上一页（触发 history.back() → popstate → 路由回到上一页）
        webView?.allowsBackForwardNavigationGestures = true
        // 长按不弹出链接预览菜单，避免干扰答题操作
        webView?.allowsLinkPreview = false
        // 滚动回弹时背景色与页面一致，避免露出黑边
        let bg = UIColor(red: 0.949, green: 0.949, blue: 0.969, alpha: 1.0)
        webView?.isOpaque = false
        webView?.backgroundColor = bg
        webView?.scrollView.backgroundColor = bg
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // 点击空白处收起键盘
        let tap = UITapGestureRecognizer(target: self, action: #selector(dismissKeyboard))
        tap.cancelsTouchesInView = false
        view.addGestureRecognizer(tap)
    }

    @objc private func dismissKeyboard() {
        view.endEditing(true)
    }
}
